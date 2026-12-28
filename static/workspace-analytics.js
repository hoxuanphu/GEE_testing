/* SkyFi-inspired Geospatial Analytics Marketplace & Interactive Map Studio (Simulation). */
(() => {
  'use strict';

  const CART_STORAGE_KEY = 'gee.analytics.cart.v1';

  const CATEGORIES = [
    {id: 'all', label: 'Tất cả'},
    {id: 'object', label: 'Phát hiện đối tượng'},
    {id: 'change', label: 'Biến động & Đô thị'},
    {id: 'agri', label: 'Nông – Lâm nghiệp'},
    {id: 'water', label: 'Thủy văn & Thiên tai'},
    {id: 'maritime', label: 'Hàng hải & Năng lượng'},
    {id: 'terrain', label: 'Địa hình & Thể tích'},
  ];

  const TIMELINE_LABELS = {
    past: 'Chẩn đoán quá khứ (Archive)',
    present: 'Đánh giá hiện tại (Near Real-Time)',
    future: 'Giám sát định kỳ (Tasking)',
  };

  const CADENCE_LABELS = {
    weekly: 'Hằng tuần',
    biweekly: 'Mỗi 2 tuần',
    monthly: 'Hằng tháng',
  };

  const FORMAT_LABELS = {
    geojson_geotiff: 'GeoJSON + GeoTIFF',
    shapefile_pdf: 'Shapefile + Báo cáo PDF',
    full_gis: 'Gói GIS đầy đủ (GPKG + COG)',
  };

  const PAYMENT_LABELS = {
    invoice: 'Hạn mức tổ chức (PO / Invoice)',
    card_demo: 'Thẻ doanh nghiệp (Mô phỏng)',
    credit_wallet: 'Số dư tín dụng tài khoản (Mô phỏng)',
  };

  const ADDON_SERVICES = [
    {
      id: 'timeseries_delta',
      name: 'So sánh biến động chuỗi thời gian',
      shortDesc: 'Đồng đăng ký thêm mốc lịch sử để vẽ biểu đồ xu hướng (chưa gồm phí mua ảnh thương mại mốc bổ sung, nếu có).',
      pricingMode: 'per_km2',
      pricePerKm2: 3.5,
      minUsd: 75,
      priceUsd: 75,
      unitLabel: '+$3.50/km² (tối thiểu $75)',
      deliverable: 'Biểu đồ biến động đa thời điểm (CSV + JSON)',
    },
    {
      id: 'gis_vector_pack',
      name: 'Xuất gói Vector GIS chuẩn hóa',
      shortDesc: 'Đóng gói GeoJSON, Shapefile (.shp) và GeoPackage kèm chuyển đổi hệ tọa độ WGS84 / VN-2000.',
      pricingMode: 'flat',
      priceUsd: 20,
      unitLabel: '+$20 / lượt',
      deliverable: 'Gói Vector GIS (GeoJSON / SHP / GPKG · VN-2000)',
    },
    {
      id: 'exec_report',
      name: 'Báo cáo điều hành tự động',
      shortDesc: 'Tổng hợp KPI, thống kê cơ cấu diện tích, biểu đồ và nhận định AI sẵn sàng trình bày.',
      pricingMode: 'flat',
      priceUsd: 40,
      unitLabel: '+$40 / lượt',
      deliverable: 'Báo cáo tổng hợp điều hành (JSON / PDF mô phỏng)',
    },
    {
      id: 'qa_qc_review',
      name: 'Kiểm duyệt chuyên gia QA/QC',
      shortDesc: 'Chuyên gia GIS rà soát thủ công sai số phân loại và hiệu chỉnh ranh giới đạt độ chính xác >95%.',
      pricingMode: 'per_km2',
      pricePerKm2: 4.0,
      minUsd: 180,
      priceUsd: 180,
      unitLabel: '+$4.00/km² (tối thiểu $180)',
      deliverable: 'Chứng nhận kiểm duyệt QA/QC & nhật ký hiệu chỉnh',
    },
    {
      id: 'recurring_watch',
      name: 'Cảnh báo định kỳ tự động',
      shortDesc: 'Tự động theo dõi cảnh mới qua ROI và gửi cảnh báo vượt ngưỡng theo lịch (chưa gồm phí mua ảnh mới mỗi kỳ).',
      pricingMode: 'flat',
      priceUsd: 75,
      unitLabel: '+$75 / kỳ',
      deliverable: 'Webhook / Email cảnh báo biến động theo lịch',
    },
    {
      id: 'context_fusion',
      name: 'Đối chiếu lớp phụ trợ (AIS / DEM / Địa chính)',
      shortDesc: 'Kết hợp tín hiệu tàu AIS thương mại, mô hình độ cao DEM hoặc ranh giới hành chính vào kết quả.',
      pricingMode: 'flat',
      priceUsd: 110,
      unitLabel: '+$110 / lượt',
      deliverable: 'Bảng thuộc tính mở rộng kèm dữ liệu đối chiếu',
    },
  ];

  const IMAGERY_PAIRINGS = [
    {
      id: 'open_data',
      name: 'Dữ liệu mở Sentinel-1 / Sentinel-2 / Landsat',
      desc: 'Miễn phí ảnh vệ tinh · Phí dịch vụ phân tích giảm 50% so với dữ liệu thương mại độ phân giải cao.',
      pricePerKm2: 0,
      minUsd: 0,
      requiresOpenData: true,
      discountPct: 50,
    },
    {
      id: 'archive',
      name: 'Ảnh lưu trữ thương mại (Archive)',
      desc: 'Ảnh thương mại độ phân giải cao (30 cm – 3 m) có sẵn, áp dụng 100% đơn giá phân tích VHR.',
      pricePerKm2: 1.8,
      minUsd: 15,
      requiresOpenData: false,
      discountPct: 0,
    },
    {
      id: 'tasking',
      name: 'Đặt chụp vệ tinh mới (Tasking)',
      desc: 'Ủy quyền lập lịch vệ tinh thương mại chụp mới qua ROI và chạy phân tích độ phân giải cao.',
      pricePerKm2: 12,
      minUsd: 200,
      requiresOpenData: false,
      discountPct: 0,
    },
    {
      id: 'workspace',
      name: 'Dữ liệu miễn phí / sẵn có trong Workspace',
      desc: 'Miễn phí ảnh đầu vào · Phí dịch vụ phân tích giảm 50% so với dữ liệu thương mại độ phân giải cao.',
      pricePerKm2: 0,
      minUsd: 0,
      requiresOpenData: false,
      discountPct: 50,
    },
  ];

  const IMAGING_PROVIDERS = [
    {
      id: 'auto',
      name: 'Tự động chọn hãng tối ưu',
      shortName: 'Tự động (Tối ưu)',
      sensors: ['optical', 'multispectral', 'sar'],
      modes: ['open_data', 'archive', 'tasking'],
      resolution: 'Tự động khớp độ phân giải & chế độ chụp của sản phẩm',
      isOpenData: false,
      isVhr: true,
      supportsStereo: true,
      isAuto: true,
      archiveRate: null,
      archiveMinUsd: null,
      taskingRate: null,
      taskingMinAreaKm2: null,
      note: 'Nền tảng tự chọn hãng tương thích có lịch bay sớm nhất và đơn giá tối ưu cho dịch vụ này.',
    },
    {
      id: 'esa_optical',
      name: 'ESA (Sentinel-2)',
      shortName: 'ESA Sentinel-2',
      sensors: ['optical', 'multispectral'],
      modes: ['open_data'],
      resolution: '10 m · Đa phổ (Copernicus)',
      isOpenData: true,
      isVhr: false,
      supportsStereo: false,
      archiveRate: 0,
      archiveMinUsd: 0,
      taskingRate: 0,
      taskingMinAreaKm2: 0,
      note: 'Dữ liệu mở Copernicus, tái chụp ~5 ngày.',
    },
    {
      id: 'usgs',
      name: 'USGS (Landsat 8/9)',
      shortName: 'USGS Landsat 8/9',
      sensors: ['optical', 'multispectral'],
      modes: ['open_data'],
      resolution: '30 m · Đa phổ / Nhiệt',
      isOpenData: true,
      isVhr: false,
      supportsStereo: false,
      archiveRate: 0,
      archiveMinUsd: 0,
      taskingRate: 0,
      taskingMinAreaKm2: 0,
      note: 'Dữ liệu mở USGS, chuỗi lịch sử dài.',
    },
    {
      id: 'planet_skysat',
      name: 'Planet (SkySat · 50 cm)',
      shortName: 'Planet SkySat',
      sensors: ['optical', 'multispectral'],
      modes: ['archive', 'tasking'],
      resolution: '50 cm class · SkySat (Mono / Stereo)',
      isOpenData: false,
      isVhr: true,
      supportsStereo: true,
      archiveRate: 6.5,
      archiveMinUsd: 65,
      taskingRate: 12.0,
      taskingMinAreaKm2: 25,
      note: 'Tái chụp nhiều lần/ngày · Hỗ trợ Stereo & Tri-Stereo 3D.',
    },
    {
      id: 'airbus_pneo',
      name: 'Airbus (Pléiades Neo · 30 cm)',
      shortName: 'Airbus Pléiades Neo',
      sensors: ['optical', 'multispectral'],
      modes: ['archive', 'tasking'],
      resolution: '30 cm class · Pléiades Neo (Tri-Stereo)',
      isOpenData: false,
      isVhr: true,
      supportsStereo: true,
      archiveRate: 11.5,
      archiveMinUsd: 115,
      taskingRate: 22.5,
      taskingMinAreaKm2: 25,
      note: 'Chuẩn Tri-Stereo 30 cm cho mỏ sâu, đô thị dày đặc & DSM độ chính xác cao.',
    },
    {
      id: 'vantor_vhr',
      name: 'Vantor / Maxar (30 cm VHR)',
      shortName: 'Vantor 30 cm',
      sensors: ['optical', 'multispectral'],
      modes: ['archive', 'tasking'],
      resolution: '30 cm class · WorldView / Legion',
      isOpenData: false,
      isVhr: true,
      supportsStereo: true,
      archiveRate: 12.5,
      archiveMinUsd: 125,
      taskingRate: 24.0,
      taskingMinAreaKm2: 25,
      note: 'Độ chính xác trắc địa cao · Hỗ trợ Stereo & Tri-Stereo 3D.',
    },
    {
      id: 'planet_dove',
      name: 'Planet (SuperDove · 3 m)',
      shortName: 'Planet SuperDove',
      sensors: ['optical', 'multispectral'],
      modes: ['archive', 'tasking'],
      resolution: '3 m class · 8 band đa phổ',
      isOpenData: false,
      isVhr: false,
      supportsStereo: false,
      archiveRate: 1.8,
      archiveMinUsd: 25,
      taskingRate: 2.5,
      taskingMinAreaKm2: 25,
      note: 'Quét phủ hằng ngày · Tối ưu nông nghiệp, lớp phủ và biến động diện rộng.',
    },
    {
      id: 'esa_sar',
      name: 'ESA (Sentinel-1)',
      shortName: 'ESA Sentinel-1',
      sensors: ['sar'],
      modes: ['open_data'],
      resolution: '10 m · C-band IW (Copernicus)',
      isOpenData: true,
      isVhr: false,
      supportsStereo: false,
      archiveRate: 0,
      archiveMinUsd: 0,
      taskingRate: 0,
      taskingMinAreaKm2: 0,
      note: 'Radar xuyên mây miễn phí (VV/VH), phù hợp ngập lụt & vết dầu diện rộng.',
    },
    {
      id: 'iceye_spot',
      name: 'ICEYE (Spot · 50 cm)',
      shortName: 'ICEYE Spot 50 cm',
      sensors: ['sar'],
      modes: ['archive', 'tasking'],
      resolution: '50 cm class · Spot X-band',
      isOpenData: false,
      isVhr: true,
      supportsStereo: false,
      archiveRate: 12.0,
      archiveMinUsd: 120,
      taskingRate: 25.0,
      taskingMinAreaKm2: 25,
      note: 'Radar X-band xuyên mây 24/7, độ chi tiết cao cho tàu thuyền & ngập đô thị.',
    },
    {
      id: 'iceye_strip',
      name: 'ICEYE (Strip · 3 m)',
      shortName: 'ICEYE Strip 3 m',
      sensors: ['sar'],
      modes: ['archive', 'tasking'],
      resolution: '3 m class · Stripmap X-band',
      isOpenData: false,
      isVhr: true,
      supportsStereo: false,
      archiveRate: 7.0,
      archiveMinUsd: 70,
      taskingRate: 14.0,
      taskingMinAreaKm2: 25,
      note: 'Dải quét rộng xuyên mây, cân bằng chi phí và diện tích giám sát.',
    },
    {
      id: 'umbra_spot',
      name: 'Umbra (Spotlight · 1 m)',
      shortName: 'Umbra 1 m',
      sensors: ['sar'],
      modes: ['archive', 'tasking'],
      resolution: '1 m class · Umbra Spotlight',
      isOpenData: false,
      isVhr: true,
      supportsStereo: false,
      archiveRate: 13.5,
      archiveMinUsd: 135,
      taskingRate: 27.0,
      taskingMinAreaKm2: 25,
      note: 'Ảnh SAR độ tương phản cao, đặt chụp linh hoạt theo cửa sổ giờ.',
    },
    {
      id: 'synspective_strip',
      name: 'Synspective (StriX · 3 m)',
      shortName: 'Synspective StriX',
      sensors: ['sar'],
      modes: ['archive', 'tasking'],
      resolution: '3 m class · StriX Stripmap',
      isOpenData: false,
      isVhr: true,
      supportsStereo: false,
      archiveRate: 8.0,
      archiveMinUsd: 80,
      taskingRate: 16.0,
      taskingMinAreaKm2: 25,
      note: 'Chòm vệ tinh StriX X-band tối ưu khu vực châu Á – Thái Bình Dương.',
    },
  ];

  // Product-specific acquisition & per-km² pricing profile (flexible per analytics product)
  const PRODUCT_PRICING_PROFILES = {
    building_footprint: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 5,
      requiresVhr: true,
      requiresStereo: false,
      autoProviderId: 'planet_skysat',
      acquisitionLabel: '1 ảnh VHR (30–50 cm)',
      pricingNote: 'Cần 1 cảnh quang học siêu phân giải (≤ 50 cm). Phí phân tích tính tối thiểu 5 km².',
    },
    change_detection: {
      acquisitionMode: 'bitemporal',
      sceneCount: 2,
      minBillableAreaKm2: 5,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'planet_skysat',
      acquisitionLabel: '2 ảnh Trước / Sau',
      pricingNote: 'Cần 2 mốc ảnh (Trước & Sau). Archive tính 2 cảnh lưu trữ; Tasking tính 1 cảnh nền Archive + 1 cảnh đặt chụp mới.',
    },
    maritime_vessel: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'iceye_spot',
      acquisitionLabel: '1 ảnh SAR xuyên mây',
      pricingNote: 'Cần 1 cảnh radar SAR (tối thiểu 10 km² phân tích). Dùng Sentinel-1 mở được miễn phí ảnh và giảm 50% phí phân tích.',
    },
    flood_extent: {
      acquisitionMode: 'bitemporal',
      sceneCount: 2,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'iceye_strip',
      acquisitionLabel: '2 ảnh SAR (Nền & Lũ)',
      pricingNote: 'Cần cặp 2 ảnh SAR (1 ảnh nền mùa khô + 1 ảnh trong lũ). Dùng Sentinel-1 mở miễn phí ảnh và giảm 50% phí phân tích.',
    },
    crop_health_ndvi: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'planet_dove',
      acquisitionLabel: '1 ảnh đa phổ (3–10 m)',
      pricingNote: 'Chỉ cần 1 cảnh đa phổ (tối thiểu 10 km²). Tự động dùng lớp 3 m (SuperDove) cho thương mại hoặc Sentinel-2 cho ảnh mở.',
    },
    canopy_deforestation: {
      acquisitionMode: 'bitemporal',
      sceneCount: 2,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'planet_dove',
      acquisitionLabel: '2 ảnh đa phổ (2 mốc)',
      pricingNote: 'So sánh độ che phủ tán rừng giữa 2 mốc thời gian (Archive ×2 cảnh; Tasking gồm 1 cảnh nền + 1 cảnh mới).',
    },
    vehicle_counting: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 2,
      requiresVhr: true,
      requiresStereo: false,
      autoProviderId: 'vantor_vhr',
      acquisitionLabel: '1 ảnh siêu nét 30–50 cm',
      pricingNote: 'Yêu cầu ảnh VHR 30–50 cm để nhận diện từng xe (tối thiểu 2 km² phân tích, phù hợp cảng biển & bãi logistics).',
    },
    stockpile_volume: {
      acquisitionMode: 'stereo',
      sceneCount: 2,
      defaultStereoMode: 'stereo',
      minBillableAreaKm2: 2,
      requiresVhr: true,
      requiresStereo: true,
      autoProviderId: 'planet_skysat',
      acquisitionLabel: 'Lập thể Stereo (2–3 góc)',
      pricingNote: 'Đo thể tích 3D bắt buộc ảnh lập thể 1 lượt bay: Stereo 2 góc (×2 đơn giá ảnh) hoặc Tri-Stereo 3 góc (×3 đơn giá ảnh).',
    },
    burn_scar_severity: {
      acquisitionMode: 'bitemporal',
      sceneCount: 2,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'planet_dove',
      acquisitionLabel: '2 ảnh Trước & Sau cháy',
      pricingNote: 'Cần cặp ảnh SWIR/NIR trước và sau cháy để tính chỉ số dNBR. Ảnh mở Sentinel-2 miễn phí ảnh và giảm 50% phí phân tích.',
    },
    land_cover_ai: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'planet_dove',
      acquisitionLabel: '1 ảnh đa phổ (3–10 m)',
      pricingNote: 'Cần 1 cảnh phủ vùng phân tích (tối thiểu 10 km²). Hỗ trợ ảnh mở 10 m hoặc thương mại 3 m SuperDove.',
    },
    solar_energy_asset: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 5,
      requiresVhr: true,
      requiresStereo: false,
      autoProviderId: 'planet_skysat',
      acquisitionLabel: '1 ảnh VHR (30–50 cm)',
      pricingNote: 'Cần 1 cảnh quang học 30–50 cm để tách từng dãy tấm pin mặt trời và trạm biến áp.',
    },
    oil_spill_sar: {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 10,
      requiresVhr: false,
      requiresStereo: false,
      autoProviderId: 'iceye_strip',
      acquisitionLabel: '1 ảnh SAR (VV)',
      pricingNote: 'Cần 1 cảnh radar SAR phân cực VV phủ vùng biển nghi ngờ (tối thiểu 10 km²). Hỗ trợ Sentinel-1 mở (-50% phí phân tích).',
    },
  };

  const CATALOG = [
    {
      id: 'building_footprint',
      name: 'Phát hiện công trình & Mở rộng đô thị',
      englishName: 'Building Footprint & Urban Extraction',
      category: 'object',
      categoryLabel: 'Phát hiện đối tượng',
      sensor: 'optical',
      sensorLabel: 'Quang học · 30–50 cm',
      timelines: ['past', 'present', 'future'],
      provider: 'GeoAI Core',
      tier: 'commercial',
      pricePerKm2: 6.5,
      minOrderUsd: 35,
      supportsOpenData: false,
      resolutionLabel: '30 – 50 cm (VHR Optical)',
      turnaround: '2 – 4 giờ',
      deliverables: ['GeoJSON Polygon', 'Shapefile', 'Mật độ xây dựng'],
      image: '/analytics/images/cat-object-detection.webp',
      imageAlt: 'Ảnh vệ tinh khu đô thị phủ đường viền nhận diện công trình và nhà xưởng',
      featured: true,
      badge: 'Phổ biến',
      summary: 'Tự động khoanh vùng mái công trình, nhà xưởng và mật độ xây dựng mới phục vụ quy hoạch đô thị và bất động sản.',
      recommendedAddons: ['gis_vector_pack', 'timeseries_delta'],
      sampleArea: {label: 'Khu đô thị Thủ Thiêm, TP.HCM', center_lon: 106.724, center_lat: 10.776, width_m: 3600, height_m: 2800},
      simSpec: {
        geomKind: 'buildings',
        unitLabel: 'công trình',
        classes: [
          {id: 'residential', label: 'Nhà ở & dân dụng', color: '#c8f782', weight: 0.56},
          {id: 'industrial', label: 'Kho bãi & công nghiệp', color: '#38bdf8', weight: 0.27},
          {id: 'new_build', label: 'Công trình mới khởi công', color: '#f59e0b', weight: 0.17},
        ],
      },
    },
    {
      id: 'change_detection',
      name: 'Phát hiện biến động bề mặt (Trước / Sau)',
      englishName: 'Multi-Temporal Change Detection',
      category: 'change',
      categoryLabel: 'Biến động & Đô thị',
      sensor: 'optical',
      sensorLabel: 'Quang học & SAR',
      timelines: ['past', 'present', 'future'],
      provider: 'SkyVision AI',
      tier: 'commercial',
      pricePerKm2: 5.0,
      minOrderUsd: 25,
      supportsOpenData: true,
      resolutionLabel: '50 cm – 10 m (Đa nguồn)',
      turnaround: '1 – 3 giờ',
      deliverables: ['Polygon biến động', 'Bản đồ chênh lệch', 'Báo cáo PDF'],
      image: '/analytics/images/cat-change-detection.webp',
      imageAlt: 'Ảnh vệ tinh so sánh trước và sau đánh dấu vùng san lấp và xây dựng mới',
      featured: true,
      badge: 'Đề xuất',
      summary: 'So sánh hai hoặc nhiều mốc thời gian để định lượng san lấp mặt bằng, mở đường, xây dựng mới hoặc thay đổi hiện trạng đất.',
      recommendedAddons: ['timeseries_delta', 'exec_report'],
      sampleArea: {label: 'Hành lang sân bay Long Thành, Đồng Nai', center_lon: 107.078, center_lat: 10.795, width_m: 5500, height_m: 4200},
      simSpec: {
        geomKind: 'zones',
        unitLabel: 'vùng biến động',
        classes: [
          {id: 'cleared', label: 'San lấp / giải phóng mặt bằng', color: '#f59e0b', weight: 0.45},
          {id: 'constructed', label: 'Hạ tầng xây dựng mới', color: '#c8f782', weight: 0.35},
          {id: 'vegetation_change', label: 'Biến động thảm thực vật', color: '#38bdf8', weight: 0.20},
        ],
      },
    },
    {
      id: 'maritime_vessel',
      name: 'Phát hiện tàu thuyền & Giám sát hàng hải (SAR + AIS)',
      englishName: 'Maritime Vessel & Dark-Ship Detection',
      category: 'maritime',
      categoryLabel: 'Hàng hải & Năng lượng',
      sensor: 'sar',
      sensorLabel: 'SAR · Xuyên mây 24/7',
      timelines: ['present', 'future'],
      provider: 'ICEYE Maritime AI',
      tier: 'commercial',
      pricePerKm2: 7.5,
      minOrderUsd: 45,
      supportsOpenData: true,
      resolutionLabel: '1 – 10 m (SAR X/C-band)',
      turnaround: '30 – 90 phút',
      deliverables: ['Tọa độ tàu GeoJSON', 'Đối chiếu AIS', 'Phân loại chiều dài'],
      image: '/analytics/images/cat-maritime-energy.webp',
      imageAlt: 'Ảnh radar hàng hải đánh dấu tàu hàng và quỹ đạo di chuyển ngoài khơi',
      featured: true,
      badge: 'Xuyên mây',
      summary: 'Nhận diện tàu biển ngày đêm bất kể mây mù bằng radar SAR, phân loại kích thước và phát hiện tàu tắt bộ phát AIS (dark ships).',
      recommendedAddons: ['context_fusion', 'recurring_watch'],
      sampleArea: {label: 'Luồng hàng hải Cảng Lạch Huyện, Hải Phòng', center_lon: 106.922, center_lat: 20.808, width_m: 7200, height_m: 5400},
      simSpec: {
        geomKind: 'vessels',
        unitLabel: 'tàu phát hiện',
        classes: [
          {id: 'cargo', label: 'Tàu hàng / Container (>100m)', color: '#38bdf8', weight: 0.48},
          {id: 'fishing', label: 'Tàu dịch vụ / Đánh bắt', color: '#c8f782', weight: 0.37},
          {id: 'dark_vessel', label: 'Mục tiêu chưa khớp AIS', color: '#f97316', weight: 0.15},
        ],
      },
    },
    {
      id: 'flood_extent',
      name: 'Bản đồ ngập lụt & Mặt nước xuyên mây',
      englishName: 'SAR Flood Extent & Inundation Mapping',
      category: 'water',
      categoryLabel: 'Thủy văn & Thiên tai',
      sensor: 'sar',
      sensorLabel: 'SAR · Sentinel-1 / ICEYE',
      timelines: ['past', 'present', 'future'],
      provider: 'HydroSAR Labs',
      tier: 'open',
      pricePerKm2: 4.5,
      minOrderUsd: 30,
      supportsOpenData: true,
      resolutionLabel: '3 – 10 m (SAR C/X-band)',
      turnaround: '15 – 45 phút',
      deliverables: ['Polygon ngập GeoJSON', 'GeoTIFF mặt nước', 'Thống kê ha'],
      image: '/analytics/images/cat-flood-disaster.webp',
      imageAlt: 'Bản đồ radar vùng lưu vực sông làm nổi bật phạm vi ngập lụt màu xanh lam',
      featured: true,
      badge: 'Ảnh mở · -50% phí',
      summary: 'So sánh đường bờ nền với ảnh radar trong bão lũ để lập bản đồ phạm vi ngập tức thì xuyên qua mây dày, ước tính diện tích bị ảnh hưởng.',
      recommendedAddons: ['exec_report', 'context_fusion'],
      sampleArea: {label: 'Tứ giác Long Xuyên, An Giang', center_lon: 105.125, center_lat: 10.422, width_m: 9500, height_m: 7200},
      simSpec: {
        geomKind: 'zones',
        unitLabel: 'vùng ngập',
        classes: [
          {id: 'deep_flood', label: 'Ngập sâu (>1,0 m ước lượng)', color: '#0284c7', weight: 0.38},
          {id: 'moderate_flood', label: 'Ngập trung bình (0,3 – 1,0 m)', color: '#38bdf8', weight: 0.42},
          {id: 'saturated', label: 'Đất bão hòa ẩm / ven bờ', color: '#c8f782', weight: 0.20},
        ],
      },
    },
    {
      id: 'crop_health_ndvi',
      name: 'Đánh giá sức khỏe cây trồng & Chỉ số NDVI/EVI',
      englishName: 'Crop Health & Multispectral Vigor',
      category: 'agri',
      categoryLabel: 'Nông – Lâm nghiệp',
      sensor: 'multispectral',
      sensorLabel: 'Đa phổ · 3 – 10 m',
      timelines: ['past', 'present', 'future'],
      provider: 'AgriSense Earth',
      tier: 'open',
      pricePerKm2: 2.0,
      minOrderUsd: 16,
      supportsOpenData: true,
      resolutionLabel: '3 m (Planet) / 10 m (S2)',
      turnaround: '15 – 30 phút',
      deliverables: ['NDVI / NDMI GeoTIFF', 'Phân vùng sinh trưởng', 'Bảng thống kê'],
      image: '/analytics/images/cat-agri-forestry.webp',
      imageAlt: 'Ảnh đa phổ cánh đồng nông nghiệp theo thang chỉ số sinh trưởng thực vật xanh',
      featured: false,
      badge: 'Ảnh mở · -50% phí',
      summary: 'Tính toán chuỗi chỉ số sinh khối NDVI, EVI và độ ẩm lá NDMI giúp phát hiện sớm vùng cây suy yếu, thiếu nước hoặc sâu bệnh.',
      recommendedAddons: ['timeseries_delta', 'gis_vector_pack'],
      sampleArea: {label: 'Vùng chuyên canh lúa Thoại Sơn, An Giang', center_lon: 105.245, center_lat: 10.265, width_m: 6200, height_m: 4800},
      simSpec: {
        geomKind: 'grid',
        unitLabel: 'ô phân vùng nông nghiệp',
        classes: [
          {id: 'vigorous', label: 'Sinh trưởng tốt (NDVI > 0,65)', color: '#22c55e', weight: 0.52},
          {id: 'moderate', label: 'Trung bình (0,40 – 0,65)', color: '#c8f782', weight: 0.33},
          {id: 'stress', label: 'Cảnh báo thiếu nước / stress', color: '#f59e0b', weight: 0.15},
        ],
      },
    },
    {
      id: 'canopy_deforestation',
      name: 'Chiều cao tán rừng & Giám sát mất rừng',
      englishName: 'Forest Canopy Height & Deforestation Alert',
      category: 'agri',
      categoryLabel: 'Nông – Lâm nghiệp',
      sensor: 'multispectral',
      sensorLabel: 'Đa phổ + SAR Fusion',
      timelines: ['past', 'present', 'future'],
      provider: 'ForestGuard AI',
      tier: 'commercial',
      pricePerKm2: 3.5,
      minOrderUsd: 20,
      supportsOpenData: true,
      resolutionLabel: '3 – 10 m (Optical + SAR)',
      turnaround: '1 – 2 giờ',
      deliverables: ['Canopy Raster', 'Cảnh báo mất rừng', 'Ước tính sinh khối'],
      image: '/analytics/images/cat-agri-forestry.webp',
      imageAlt: 'Bản đồ phân tích mật độ tán rừng nhiệt đới và biến động độ che phủ',
      featured: false,
      badge: 'ESG / Carbon',
      summary: 'Theo dõi độ che phủ tán rừng, phát hiện sớm điểm khai phá trái phép và ước tính sinh khối phục vụ kiểm kê carbon (MRV).',
      recommendedAddons: ['timeseries_delta', 'recurring_watch'],
      sampleArea: {label: 'Vùng đệm VQG Yok Đôn, Đắk Lắk', center_lon: 107.725, center_lat: 12.865, width_m: 8200, height_m: 6000},
      simSpec: {
        geomKind: 'zones',
        unitLabel: 'khoảnh rừng giám sát',
        classes: [
          {id: 'dense_canopy', label: 'Rừng tán kín (>18 m)', color: '#16a34a', weight: 0.58},
          {id: 'secondary', label: 'Rừng phục hồi / trung bình', color: '#c8f782', weight: 0.29},
          {id: 'loss_alert', label: 'Điểm cảnh báo suy giảm tán', color: '#ef4444', weight: 0.13},
        ],
      },
    },
    {
      id: 'vehicle_counting',
      name: 'Đếm phương tiện & Lưu lượng bãi vận tải',
      englishName: 'Vehicle & Fleet Counting',
      category: 'object',
      categoryLabel: 'Phát hiện đối tượng',
      sensor: 'optical',
      sensorLabel: 'Quang học VHR · 30 cm',
      timelines: ['past', 'present'],
      provider: 'UrbanPulse AI',
      tier: 'commercial',
      pricePerKm2: 9.0,
      minOrderUsd: 50,
      supportsOpenData: false,
      resolutionLabel: '30 – 50 cm (VHR Optical)',
      turnaround: '2 – 4 giờ',
      deliverables: ['Bounding Box GeoJSON', 'Phân loại xe', 'Mật độ bãi đỗ'],
      image: '/analytics/images/cat-object-detection.webp',
      imageAlt: 'Ảnh vệ tinh siêu nét phát hiện xe tải, container và mật độ giao thông',
      featured: false,
      badge: 'Độ phân giải 30 cm',
      summary: 'Đếm tự động xe con, xe tải nặng và container tại cảng biển, khu công nghiệp và trung tâm thương mại để đo lường hoạt động kinh tế.',
      recommendedAddons: ['exec_report', 'qa_qc_review'],
      sampleArea: {label: 'Cảng Cát Lái, TP. Thủ Đức', center_lon: 106.791, center_lat: 10.761, width_m: 2600, height_m: 2000},
      simSpec: {
        geomKind: 'vessels',
        unitLabel: 'phương tiện phát hiện',
        classes: [
          {id: 'trucks', label: 'Xe đầu kéo / Xe tải nặng', color: '#f59e0b', weight: 0.44},
          {id: 'cars', label: 'Xe con & thương mại nhẹ', color: '#c8f782', weight: 0.41},
          {id: 'heavy', label: 'Thiết bị / Container cụm', color: '#38bdf8', weight: 0.15},
        ],
      },
    },
    {
      id: 'stockpile_volume',
      name: 'Đo thể tích bãi vật liệu & Khai khoáng (3D)',
      englishName: 'Commodity Stockpile Volume Measurement',
      category: 'terrain',
      categoryLabel: 'Địa hình & Thể tích',
      sensor: 'optical',
      sensorLabel: 'Quang học Stereo / DSM',
      timelines: ['past', 'present', 'future'],
      provider: 'VoluMetric 3D',
      tier: 'commercial',
      pricePerKm2: 14.0,
      minOrderUsd: 85,
      supportsOpenData: false,
      resolutionLabel: '50 cm Stereo DSM',
      turnaround: '4 – 8 giờ',
      deliverables: ['DSM 3D GeoTIFF', 'Bảng thể tích (m³)', 'Đường đồng mức'],
      image: '/analytics/images/cat-terrain-volume.webp',
      imageAlt: 'Mô hình số độ cao 3D với các đường đồng mức đo thể tích mỏ đá và bãi vật liệu',
      featured: false,
      badge: '3D Volumetric',
      summary: 'Tái tạo bề mặt 3D từ ảnh lập thể để đo thể tích (m³) các bãi than, quặng, cát đá xây dựng và theo dõi tiến độ khai thác mỏ.',
      recommendedAddons: ['timeseries_delta', 'qa_qc_review'],
      sampleArea: {label: 'Cụm mỏ đá Tân Đông Hiệp – Biên Hòa', center_lon: 106.805, center_lat: 10.928, width_m: 3200, height_m: 2500},
      simSpec: {
        geomKind: 'zones',
        unitLabel: 'bãi vật liệu đo 3D',
        classes: [
          {id: 'high_pile', label: 'Bãi tập kết cao (>12 m)', color: '#f59e0b', weight: 0.36},
          {id: 'mid_pile', label: 'Bãi trung bình (5 – 12 m)', color: '#c8f782', weight: 0.44},
          {id: 'excavation', label: 'Khu vực khai đào / hạ cốt', color: '#0d9488', weight: 0.20},
        ],
      },
    },
    {
      id: 'burn_scar_severity',
      name: 'Phát hiện vết cháy & Mức độ thiệt hại (dNBR)',
      englishName: 'Wildfire Burn Scar & Severity',
      category: 'water',
      categoryLabel: 'Thủy văn & Thiên tai',
      sensor: 'multispectral',
      sensorLabel: 'Đa phổ SWIR / NIR',
      timelines: ['past', 'present'],
      provider: 'FireWatch Earth',
      tier: 'open',
      pricePerKm2: 3.0,
      minOrderUsd: 24,
      supportsOpenData: true,
      resolutionLabel: '10 – 20 m (SWIR)',
      turnaround: '20 – 40 phút',
      deliverables: ['dNBR GeoTIFF', 'Phân cấp thiệt hại', 'Polygon vùng cháy'],
      image: '/analytics/images/cat-change-detection.webp',
      imageAlt: 'Ảnh đa phổ phân tích vùng vết cháy và mức độ suy giảm thực vật sau hỏa hoạn',
      featured: false,
      badge: 'Ảnh mở · -50% phí',
      summary: 'Tính chênh lệch chỉ số cháy dNBR trước và sau sự cố để khoanh vùng ranh giới cháy rừng và phân cấp 4 mức độ thiệt hại.',
      recommendedAddons: ['exec_report', 'gis_vector_pack'],
      sampleArea: {label: 'Khu vực rừng tràm U Minh Hạ, Cà Mau', center_lon: 104.938, center_lat: 9.255, width_m: 6800, height_m: 5200},
      simSpec: {
        geomKind: 'zones',
        unitLabel: 'vùng cháy phân cấp',
        classes: [
          {id: 'high_sev', label: 'Thiệt hại nặng (dNBR > 0,66)', color: '#ef4444', weight: 0.24},
          {id: 'mod_sev', label: 'Thiệt hại trung bình', color: '#f59e0b', weight: 0.44},
          {id: 'low_sev', label: 'Ảnh hưởng nhẹ / phục hồi', color: '#c8f782', weight: 0.32},
        ],
      },
    },
    {
      id: 'land_cover_ai',
      name: 'Phân loại lớp phủ & Hiện trạng sử dụng đất',
      englishName: 'AI Land Use / Land Cover Classification',
      category: 'change',
      categoryLabel: 'Biến động & Đô thị',
      sensor: 'multispectral',
      sensorLabel: 'Đa phổ · 3 – 10 m',
      timelines: ['past', 'present', 'future'],
      provider: 'Copernicus / GeoAI',
      tier: 'open',
      pricePerKm2: 3.8,
      minOrderUsd: 28,
      supportsOpenData: true,
      resolutionLabel: '10 m (Ảnh mở) / 3 m (VHR)',
      turnaround: '20 – 60 phút',
      deliverables: ['Raster 9 lớp phủ', 'Bảng cơ cấu diện tích', 'GeoJSON'],
      image: '/analytics/images/cat-agri-forestry.webp',
      imageAlt: 'Bản đồ phân loại lớp phủ mặt đất với các nhóm đô thị, cây xanh và mặt nước',
      featured: false,
      badge: 'Ảnh mở · -50% phí',
      summary: 'Phân tách 9–12 nhóm lớp phủ (đất xây dựng, nông nghiệp, rừng, mặt nước, đất trống) với bảng cân đối diện tích theo từng khu vực.',
      recommendedAddons: ['gis_vector_pack', 'exec_report'],
      sampleArea: {label: 'Khu vực Đông Anh, Hà Nội', center_lon: 105.848, center_lat: 21.138, width_m: 7400, height_m: 5400},
      simSpec: {
        geomKind: 'grid',
        unitLabel: 'ô phân loại lớp phủ',
        classes: [
          {id: 'urban', label: 'Đất xây dựng & giao thông', color: '#f59e0b', weight: 0.34},
          {id: 'cropland', label: 'Đất nông nghiệp & cây xanh', color: '#c8f782', weight: 0.46},
          {id: 'water_body', label: 'Mặt nước & sông hồ', color: '#38bdf8', weight: 0.20},
        ],
      },
    },
    {
      id: 'solar_energy_asset',
      name: 'Phát hiện điện mặt trời & Hạ tầng năng lượng',
      englishName: 'Solar Array & Energy Asset Detection',
      category: 'maritime',
      categoryLabel: 'Hàng hải & Năng lượng',
      sensor: 'optical',
      sensorLabel: 'Quang học · 30–50 cm',
      timelines: ['past', 'present', 'future'],
      provider: 'GridSight AI',
      tier: 'commercial',
      pricePerKm2: 7.0,
      minOrderUsd: 40,
      supportsOpenData: false,
      resolutionLabel: '30 – 50 cm (Optical)',
      turnaround: '2 – 4 giờ',
      deliverables: ['Polygon giàn pin', 'Ước tính MWp', 'GeoJSON / CSV'],
      image: '/analytics/images/cat-maritime-energy.webp',
      imageAlt: 'Ảnh vệ tinh nhận diện cụm trang trại điện mặt trời và trạm biến áp ven biển',
      featured: false,
      badge: 'Năng lượng sạch',
      summary: 'Khoanh vùng trang trại điện mặt trời, điện áp mái công nghiệp và trạm biến áp, đồng thời ước tính công suất lắp đặt (MWp).',
      recommendedAddons: ['gis_vector_pack', 'exec_report'],
      sampleArea: {label: 'Cụm năng lượng tái tạo Thuận Nam, Ninh Thuận', center_lon: 108.922, center_lat: 11.452, width_m: 5800, height_m: 4400},
      simSpec: {
        geomKind: 'buildings',
        unitLabel: 'cụm giàn pin mặt trời',
        classes: [
          {id: 'utility_solar', label: 'Trang trại điện mặt trời', color: '#38bdf8', weight: 0.62},
          {id: 'rooftop_solar', label: 'Điện mặt trời áp mái', color: '#c8f782', weight: 0.26},
          {id: 'substation', label: 'Trạm biến áp & đấu nối', color: '#f59e0b', weight: 0.12},
        ],
      },
    },
    {
      id: 'oil_spill_sar',
      name: 'Phát hiện vết dầu loang trên biển (SAR)',
      englishName: 'Offshore Oil Spill & Slick Monitoring',
      category: 'terrain',
      categoryLabel: 'Địa hình & Thể tích',
      sensor: 'sar',
      sensorLabel: 'SAR · Toàn thời tiết',
      timelines: ['present', 'future'],
      provider: 'OceanSAR Watch',
      tier: 'commercial',
      pricePerKm2: 6.0,
      minOrderUsd: 40,
      supportsOpenData: true,
      resolutionLabel: '3 – 10 m (SAR VV)',
      turnaround: '30 – 60 phút',
      deliverables: ['Slick Polygon GeoJSON', 'Mức độ tin cậy', 'Cảnh báo sự cố'],
      image: '/analytics/images/cat-flood-disaster.webp',
      imageAlt: 'Ảnh radar mặt biển khoanh vùng vết dầu loang và ranh giới lan truyền',
      featured: false,
      badge: 'Ứng phó sự cố',
      summary: 'Phát hiện vùng suy giảm tán xạ ngược trên mặt biển do vết dầu loang từ tàu hoặc giàn khoan, phân biệt với vùng lặng gió tự nhiên.',
      recommendedAddons: ['context_fusion', 'recurring_watch'],
      sampleArea: {label: 'Vùng biển Vịnh Dung Quất, Quảng Ngãi', center_lon: 108.825, center_lat: 15.425, width_m: 8500, height_m: 6200},
      simSpec: {
        geomKind: 'zones',
        unitLabel: 'vùng nghi ngờ vết dầu',
        classes: [
          {id: 'high_conf', label: 'Nguy cơ cao (độ dày lớn)', color: '#f97316', weight: 0.34},
          {id: 'medium_conf', label: 'Vết loang mỏng lan rộng', color: '#fbbf24', weight: 0.43},
          {id: 'lookalike', label: 'Nhiễu mặt biển cần đối chiếu', color: '#38bdf8', weight: 0.23},
        ],
      },
    },
  ];

  // Attach product-specific pricingProfile onto every catalog item
  for (const item of CATALOG) {
    item.pricingProfile = PRODUCT_PRICING_PROFILES[item.id] || {
      acquisitionMode: 'mono',
      sceneCount: 1,
      minBillableAreaKm2: 5,
      requiresVhr: !item.supportsOpenData,
      requiresStereo: false,
      autoProviderId: item.sensor === 'sar' ? 'iceye_strip' : 'planet_skysat',
      acquisitionLabel: '1 ảnh đơn',
      pricingNote: 'Cần 1 cảnh vệ tinh phủ vùng phân tích.',
    };
  }

  // Pure helpers exported for automated testing & UI
  function normalizeText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .toLowerCase()
      .trim();
  }

  function filterCatalog(items, criteria = {}) {
    const {
      category = 'all',
      sensor = 'all',
      timeline = 'all',
      tier = 'all',
      query = '',
    } = criteria;
    const q = normalizeText(query);
    return items.filter(item => {
      if (category !== 'all' && item.category !== category) return false;
      if (sensor !== 'all' && item.sensor !== sensor) return false;
      if (timeline !== 'all' && !(item.timelines || []).includes(timeline)) return false;
      if (tier === 'open' && !item.supportsOpenData) return false;
      if (tier === 'commercial' && item.tier !== 'commercial') return false;
      if (q) {
        const haystack = normalizeText([
          item.name,
          item.englishName,
          item.categoryLabel,
          item.sensorLabel,
          item.provider,
          item.summary,
          ...(item.deliverables || []),
        ].join(' '));
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }

  function compatibleImagingProviders(service, pairingId) {
    if (!service || pairingId === 'workspace') return [];
    const profile = service.pricingProfile || {};
    const requiresVhr = profile.requiresVhr ?? !service.supportsOpenData;
    const requiresStereo = Boolean(profile.requiresStereo);
    return IMAGING_PROVIDERS
      .filter(p => p.sensors.includes(service.sensor) && p.modes.includes(pairingId))
      .map(p => {
        let disabled = false;
        let disabledReason = '';
        if (!p.isAuto && requiresStereo && !p.supportsStereo) {
          disabled = true;
          disabledReason = 'Cần vệ tinh quang học hỗ trợ chụp lập thể Stereo / Tri-Stereo 3D.';
        } else if (!p.isAuto && requiresVhr && !p.isVhr) {
          disabled = true;
          disabledReason = 'Mô hình này cần độ phân giải ≤ 50 cm (VHR).';
        }
        return {...p, disabled, disabledReason};
      });
  }

  function resolveImagingProvider(service, pairingId, providerId) {
    if (pairingId === 'workspace') return null;
    const list = compatibleImagingProviders(service, pairingId);
    const chosen = list.find(p => p.id === providerId && !p.disabled);
    return chosen || list.find(p => !p.disabled) || null;
  }

  function effectiveCommercialProvider(service, provider) {
    if (provider && !provider.isAuto) return provider;
    const autoId = service?.pricingProfile?.autoProviderId || (service?.sensor === 'sar' ? 'iceye_strip' : 'planet_skysat');
    return IMAGING_PROVIDERS.find(p => p.id === autoId) || IMAGING_PROVIDERS.find(p => p.id === 'planet_skysat');
  }

  function computeImageryCost(service, pairingId, provider, areaKm2, stereoMode = 'stereo') {
    const profile = service?.pricingProfile || {acquisitionMode: 'mono', sceneCount: 1, minBillableAreaKm2: 5};
    if (pairingId === 'open_data' || pairingId === 'workspace') {
      return {
        imageryUsd: 0,
        effectiveRatePerKm2: 0,
        effectiveBillableKm2: Math.max(areaKm2, profile.minBillableAreaKm2 || 5),
        sceneMultiplier: profile.acquisitionMode === 'stereo' ? (stereoMode === 'tristereo' ? 3 : 2) : (profile.sceneCount || 1),
        formulaLabel: 'Ảnh miễn phí ($0)',
        effectiveProvider: provider,
      };
    }

    const refProvider = effectiveCommercialProvider(service, provider);
    const archiveBillableKm2 = Math.max(areaKm2, profile.minBillableAreaKm2 || 5);
    const taskingBillableKm2 = Math.max(areaKm2, refProvider.taskingMinAreaKm2 || 25);
    const singleArchiveUsd = refProvider.archiveRate > 0
      ? Math.max(refProvider.archiveMinUsd || 0, Number((refProvider.archiveRate * archiveBillableKm2).toFixed(2)))
      : 0;
    const singleTaskingUsd = refProvider.taskingRate > 0
      ? Number((refProvider.taskingRate * taskingBillableKm2).toFixed(2))
      : 0;

    if (profile.acquisitionMode === 'stereo') {
      const mult = stereoMode === 'tristereo' ? 3 : 2;
      const modeName = stereoMode === 'tristereo' ? 'Tri-Stereo ×3' : 'Stereo ×2';
      if (pairingId === 'tasking') {
        const rate = Number((refProvider.taskingRate * mult).toFixed(2));
        return {
          imageryUsd: Number((singleTaskingUsd * mult).toFixed(2)),
          effectiveRatePerKm2: rate,
          effectiveBillableKm2: taskingBillableKm2,
          sceneMultiplier: mult,
          formulaLabel: `${modeName} · $${rate.toFixed(2)}/km² (tối thiểu ${refProvider.taskingMinAreaKm2 || 25} km²)`,
          effectiveProvider: refProvider,
        };
      }
      const rate = Number((refProvider.archiveRate * mult).toFixed(2));
      return {
        imageryUsd: Number((singleArchiveUsd * mult).toFixed(2)),
        effectiveRatePerKm2: rate,
        effectiveBillableKm2: archiveBillableKm2,
        sceneMultiplier: mult,
        formulaLabel: `${modeName} Archive · $${rate.toFixed(2)}/km²`,
        effectiveProvider: refProvider,
      };
    }

    if (profile.acquisitionMode === 'bitemporal') {
      if (pairingId === 'tasking') {
        const total = Number((singleArchiveUsd + singleTaskingUsd).toFixed(2));
        const combinedRate = Number((refProvider.archiveRate + refProvider.taskingRate).toFixed(2));
        return {
          imageryUsd: total,
          effectiveRatePerKm2: combinedRate,
          effectiveBillableKm2: taskingBillableKm2,
          sceneMultiplier: 2,
          formulaLabel: `1 nền Archive ($${refProvider.archiveRate.toFixed(2)}/km²) + 1 chụp mới ($${refProvider.taskingRate.toFixed(2)}/km²)`,
          effectiveProvider: refProvider,
        };
      }
      const rate = Number((refProvider.archiveRate * 2).toFixed(2));
      return {
        imageryUsd: Number((singleArchiveUsd * 2).toFixed(2)),
        effectiveRatePerKm2: rate,
        effectiveBillableKm2: archiveBillableKm2,
        sceneMultiplier: 2,
        formulaLabel: `2 ảnh Trước/Sau Archive · $${rate.toFixed(2)}/km²`,
        effectiveProvider: refProvider,
      };
    }

    if (pairingId === 'tasking') {
      return {
        imageryUsd: singleTaskingUsd,
        effectiveRatePerKm2: refProvider.taskingRate,
        effectiveBillableKm2: taskingBillableKm2,
        sceneMultiplier: 1,
        formulaLabel: `1 ảnh Tasking · $${refProvider.taskingRate.toFixed(2)}/km² (tối thiểu ${refProvider.taskingMinAreaKm2 || 25} km²)`,
        effectiveProvider: refProvider,
      };
    }
    return {
      imageryUsd: singleArchiveUsd,
      effectiveRatePerKm2: refProvider.archiveRate,
      effectiveBillableKm2: archiveBillableKm2,
      sceneMultiplier: 1,
      formulaLabel: `1 ảnh Archive · $${refProvider.archiveRate.toFixed(2)}/km²`,
      effectiveProvider: refProvider,
    };
  }

  function addonPriceForArea(addon, billableAreaKm2) {
    if (!addon) return 0;
    if (addon.pricingMode === 'per_km2') {
      const area = Math.max(Number(billableAreaKm2) || 0, 5);
      return Math.max(addon.minUsd || 0, Number(((addon.pricePerKm2 || 0) * area).toFixed(2)));
    }
    return Number(addon.priceUsd || 0);
  }

  function computeQuote(service, options = {}) {
    if (!service) {
      return {
        areaKm2: 0,
        billableAreaKm2: 0,
        imageryUsd: 0,
        analysisUsd: 0,
        addonsUsd: 0,
        rushUsd: 0,
        totalUsd: 0,
        isFree: true,
        selectedAddons: [],
        imagingProvider: null,
        imageryDetail: null,
        breakdownText: 'Chọn dịch vụ để tính giá',
      };
    }
    const profile = service.pricingProfile || {acquisitionMode: 'mono', sceneCount: 1, minBillableAreaKm2: 5};
    const rawArea = Number(options.areaKm2);
    const hasArea = Number.isFinite(rawArea) && rawArea > 0;
    const areaKm2 = hasArea ? rawArea : 10;
    const billableAreaKm2 = Math.max(areaKm2, profile.minBillableAreaKm2 || 5);
    const pairingId = options.pairingId || (service.supportsOpenData ? 'open_data' : 'archive');
    const stereoMode = options.stereoMode || profile.defaultStereoMode || 'stereo';
    const provider = resolveImagingProvider(service, pairingId, options.imagingProviderId || 'auto');

    const imageryDetail = computeImageryCost(service, pairingId, provider, areaKm2, stereoMode);
    const imageryUsd = imageryDetail.imageryUsd;

    const isOpenOrFreeImagery = pairingId === 'open_data' || pairingId === 'workspace';
    const analysisDiscountPct = isOpenOrFreeImagery ? 50 : 0;
    const commercialAnalysisUsd = Math.max(
      service.minOrderUsd || 0,
      Number(((service.pricePerKm2 || 0) * billableAreaKm2).toFixed(2))
    );
    const analysisUsd = Number((commercialAnalysisUsd * (isOpenOrFreeImagery ? 0.5 : 1)).toFixed(2));

    const addonSet = new Set(options.addonIds || []);
    const selectedAddons = ADDON_SERVICES
      .filter(a => addonSet.has(a.id))
      .map(a => ({...a, computedPriceUsd: addonPriceForArea(a, billableAreaKm2)}));
    const addonsUsd = Number(selectedAddons.reduce((sum, item) => sum + item.computedPriceUsd, 0).toFixed(2));

    const subtotal = imageryUsd + analysisUsd + addonsUsd;
    const rushUsd = options.priority === 'rush' && subtotal > 0 ? Number((subtotal * 0.25).toFixed(2)) : 0;
    const totalUsd = Number((subtotal + rushUsd).toFixed(2));
    const isFree = totalUsd === 0;

    const parts = [];
    const providerLabel = provider
      ? (provider.isAuto && imageryUsd > 0 && imageryDetail.effectiveProvider
          ? `Tự động · ~${imageryDetail.effectiveProvider.shortName}`
          : provider.isAuto ? '' : provider.shortName)
      : '';
    const multTag = imageryUsd > 0 && imageryDetail.sceneMultiplier > 1 ? ` ×${imageryDetail.sceneMultiplier}` : '';
    const providerTag = providerLabel ? ` (${providerLabel}${multTag})` : multTag;
    parts.push(`Ảnh${providerTag}: ${imageryUsd > 0 ? `$${imageryUsd.toFixed(2)}` : 'Miễn phí'}`);
    parts.push(
      isOpenOrFreeImagery
        ? `Phân tích (-50% ảnh mở): $${analysisUsd.toFixed(2)}`
        : `Phân tích ($${service.pricePerKm2.toFixed(2)}/km²): $${analysisUsd.toFixed(2)}`
    );
    parts.push(`Đi kèm (${selectedAddons.length}): ${addonsUsd > 0 ? `$${addonsUsd.toFixed(2)}` : '$0'}`);
    if (rushUsd > 0) parts.push(`Ưu tiên nhanh: +$${rushUsd.toFixed(2)}`);

    return {
      areaKm2: Number(areaKm2.toFixed(2)),
      hasRoiArea: hasArea,
      billableAreaKm2: Number(billableAreaKm2.toFixed(2)),
      imageryUsd,
      imageryDetail,
      stereoMode: profile.acquisitionMode === 'stereo' ? stereoMode : null,
      commercialAnalysisUsd,
      analysisDiscountPct,
      analysisUsd,
      addonsUsd,
      rushUsd,
      totalUsd,
      isFree,
      selectedAddons,
      imagingProvider: provider,
      breakdownText: parts.join(' · '),
    };
  }

  function seededRandom(seedStr) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i++) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h += 0x6d2b79f5;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function geometryBbox(geometry) {
    const coords = [];
    const walk = node => {
      if (!Array.isArray(node)) return;
      if (typeof node[0] === 'number' && typeof node[1] === 'number') {
        coords.push(node);
      } else {
        for (const child of node) walk(child);
      }
    };
    walk(geometry?.coordinates);
    if (!coords.length) return [106.7, 10.75, 106.75, 10.8];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of coords) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    return [minX, minY, maxX, maxY];
  }

  function generateSimulationGeoJson(service, roiGeometry, options = {}) {
    const [west, south, east, north] = geometryBbox(roiGeometry);
    const spanX = Math.max(east - west, 0.002);
    const spanY = Math.max(north - south, 0.002);
    const confidenceMin = Number(options.confidence || 80);
    const areaKm2 = Math.max(Number(options.areaKm2) || 12, 0.2);
    const rand = seededRandom(`${service.id}:${west.toFixed(4)}:${south.toFixed(4)}:${east.toFixed(4)}:${confidenceMin}`);
    const spec = service.simSpec;
    const classes = spec.classes;

    const pickClass = () => {
      const r = rand();
      let acc = 0;
      for (const cls of classes) {
        acc += cls.weight;
        if (r <= acc) return cls;
      }
      return classes[classes.length - 1];
    };

    const features = [];
    const countsByClass = new Map(classes.map(c => [c.id, 0]));
    const count = spec.geomKind === 'grid' ? 24 : spec.geomKind === 'buildings' ? 26 : spec.geomKind === 'vessels' ? 18 : 14;

    if (spec.geomKind === 'grid') {
      const cols = 6, rows = 4;
      const cellW = (spanX * 0.86) / cols;
      const cellH = (spanY * 0.86) / rows;
      const padX = spanX * 0.07;
      const padY = spanY * 0.07;
      let idx = 1;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const cls = pickClass();
          countsByClass.set(cls.id, (countsByClass.get(cls.id) || 0) + 1);
          const x0 = west + padX + c * cellW;
          const y0 = south + padY + r * cellH;
          const x1 = x0 + cellW * 0.92;
          const y1 = y0 + cellH * 0.92;
          const conf = Math.min(99, Math.round(confidenceMin + rand() * (98 - confidenceMin)));
          const cellAreaHa = Number(((areaKm2 * 100) / (cols * rows)).toFixed(2));
          features.push({
            type: 'Feature',
            properties: {
              id: `${service.id}_${idx++}`,
              service_id: service.id,
              class_id: cls.id,
              label: cls.label,
              color: cls.color,
              confidence_pct: conf,
              area_ha: cellAreaHa,
              simulation: true,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]],
            },
          });
        }
      }
    } else if (spec.geomKind === 'vessels') {
      for (let i = 1; i <= count; i++) {
        const cls = pickClass();
        countsByClass.set(cls.id, (countsByClass.get(cls.id) || 0) + 1);
        const lon = west + spanX * (0.1 + rand() * 0.8);
        const lat = south + spanY * (0.1 + rand() * 0.8);
        const conf = Math.min(99, Math.round(confidenceMin + rand() * (99 - confidenceMin)));
        const lengthM = Math.round(12 + rand() * 145);
        features.push({
          type: 'Feature',
          properties: {
            id: `${service.id}_${i}`,
            service_id: service.id,
            class_id: cls.id,
            label: cls.label,
            color: cls.color,
            confidence_pct: conf,
            length_m: lengthM,
            simulation: true,
          },
          geometry: {type: 'Point', coordinates: [Number(lon.toFixed(6)), Number(lat.toFixed(6))]},
        });
      }
    } else {
      for (let i = 1; i <= count; i++) {
        const cls = pickClass();
        countsByClass.set(cls.id, (countsByClass.get(cls.id) || 0) + 1);
        const cx = west + spanX * (0.14 + rand() * 0.72);
        const cy = south + spanY * (0.14 + rand() * 0.72);
        const scale = spec.geomKind === 'buildings' ? 0.045 : 0.11;
        const hw = spanX * (scale * (0.55 + rand() * 0.9));
        const hh = spanY * (scale * (0.55 + rand() * 0.9));
        const conf = Math.min(99, Math.round(confidenceMin + rand() * (99 - confidenceMin)));
        const polyAreaHa = Number((areaKm2 * 100 * (hw / spanX) * (hh / spanY) * 4).toFixed(2));
        features.push({
          type: 'Feature',
          properties: {
            id: `${service.id}_${i}`,
            service_id: service.id,
            class_id: cls.id,
            label: cls.label,
            color: cls.color,
            confidence_pct: conf,
            area_ha: Math.max(0.05, polyAreaHa),
            simulation: true,
          },
          geometry: {
            type: 'Polygon',
            coordinates: [[
              [cx - hw, cy - hh],
              [cx + hw, cy - hh * (0.85 + rand() * 0.3)],
              [cx + hw * (0.85 + rand() * 0.3), cy + hh],
              [cx - hw, cy + hh * (0.85 + rand() * 0.3)],
              [cx - hw, cy - hh],
            ]],
          },
        });
      }
    }

    const totalDetected = features.length;
    const avgConf = Math.round(
      features.reduce((s, f) => s + f.properties.confidence_pct, 0) / Math.max(1, totalDetected)
    );
    const coveredHa = Number(
      Math.min(
        areaKm2 * 100,
        features.reduce((s, f) => s + (f.properties.area_ha || 0.4), 0)
      ).toFixed(1)
    );
    const breakdown = classes.map(cls => {
      const c = countsByClass.get(cls.id) || 0;
      return {
        id: cls.id,
        label: cls.label,
        color: cls.color,
        count: c,
        pct: Math.round((c / Math.max(1, totalDetected)) * 100),
      };
    });

    return {
      geojson: {
        type: 'FeatureCollection',
        properties: {
          simulation: true,
          service_id: service.id,
          service_name: service.name,
          generated_at: new Date().toISOString(),
          confidence_threshold_pct: confidenceMin,
          roi_area_km2: Number(areaKm2.toFixed(2)),
        },
        features,
      },
      summary: {
        totalDetected,
        unitLabel: spec.unitLabel,
        avgConfidencePct: avgConf,
        coveredHa,
        roiAreaKm2: Number(areaKm2.toFixed(2)),
        breakdown,
      },
    };
  }

  // Export core engine immediately for Node.js tests even when DOM/Leaflet isn't mounted
  const publicApi = {
    CATEGORIES,
    ADDON_SERVICES,
    IMAGERY_PAIRINGS,
    IMAGING_PROVIDERS,
    PRODUCT_PRICING_PROFILES,
    CATALOG,
    normalizeText,
    filterCatalog,
    compatibleImagingProviders,
    resolveImagingProvider,
    computeImageryCost,
    addonPriceForArea,
    computeQuote,
    generateSimulationGeoJson,
  };
  if (typeof window !== 'undefined') {
    window.WorkspaceAnalytics = publicApi;
  }
  if (typeof document === 'undefined' || !document.getElementById('workspaceAnalytics')) {
    return;
  }

  // DOM Binding
  const get = id => document.getElementById(id);
  const pane = get('workspaceAnalytics');
  const catalogView = get('analyticsCatalogView');
  const studioView = get('analyticsStudioView');
  const studioFooter = get('analyticsStudioFooter');
  const backBtn = get('analyticsBackToCatalog');
  const openStudioBtn = get('analyticsOpenStudioBtn');
  const searchInput = get('analyticsSearchInput');
  const heroCta = get('analyticsHeroCta');
  const chipList = get('analyticsCategoryChips');
  const sensorFilter = get('analyticsSensorFilter');
  const tierFilter = get('analyticsTierFilter');
  const resetFiltersBtn = get('analyticsResetFilters');
  const emptyResetBtn = get('analyticsEmptyReset');
  const resultCount = get('analyticsResultCount');
  const catalogGrid = get('analyticsCatalogGrid');
  const emptyFilter = get('analyticsEmptyFilter');
  const addonsShowcaseGrid = get('analyticsAddonsShowcaseGrid');
  const addonPreselectCount = get('analyticsAddonPreselectCount');

  // Studio controls
  const selectedBanner = get('analyticsSelectedBanner');
  const roiAreaBadge = get('analyticsRoiAreaBadge');
  const roiDesc = get('analyticsRoiDesc');
  const drawRoiBtn = get('analyticsDrawRoiBtn');
  const sampleRoiBtn = get('analyticsSampleRoiBtn');
  const acquisitionBadge = get('analyticsAcquisitionBadge');
  const acquisitionNote = get('analyticsAcquisitionNote');
  const stereoField = get('analyticsStereoField');
  const pairingList = get('analyticsPairingList');
  const providerField = get('analyticsProviderField');
  const providerList = get('analyticsProviderList');
  const providerNote = get('analyticsProviderNote');
  const startDateInput = get('analyticsStartDate');
  const endDateInput = get('analyticsEndDate');
  const cadenceField = get('analyticsCadenceField');
  const cadenceSelect = get('analyticsCadence');
  const studioAddonsList = get('analyticsStudioAddonsList');
  const confidenceInput = get('analyticsConfidence');
  const confidenceVal = get('analyticsConfidenceVal');
  const formatSelect = get('analyticsOutputFormat');
  const prioritySelect = get('analyticsPriority');
  const inputSummary = get('analyticsInputSummary');
  const addonsSummary = get('analyticsAddonsSummary');
  const paramsSummary = get('analyticsParamsSummary');
  const footerArea = get('analyticsFooterArea');
  const footerPrice = get('analyticsFooterPrice');
  const footerBreakdown = get('analyticsFooterBreakdown');
  const runSimBtn = get('analyticsRunSimBtn');
  const addToCartBtn = get('analyticsAddToCartBtn');
  const studioStatus = get('analyticsStudioStatus');

  // Result & Map Legend controls
  const runResultSection = get('analyticsRunResult');
  const runMeta = get('analyticsRunMeta');
  const runProgressWrap = get('analyticsRunProgressWrap');
  const runStage = get('analyticsRunStage');
  const runProgress = get('analyticsRunProgress');
  const runBody = get('analyticsRunBody');
  const kpiGrid = get('analyticsKpiGrid');
  const breakdownChart = get('analyticsBreakdownChart');
  const deliverablesList = get('analyticsDeliverablesList');
  const downloadGeoJsonBtn = get('analyticsDownloadGeoJson');
  const downloadReportBtn = get('analyticsDownloadReport');

  const mapLegend = get('analyticsMapLegend');
  const mapTitle = get('analyticsMapTitle');
  const mapCount = get('analyticsMapCount');
  const legendItemsNode = get('analyticsLegendItems');
  const legendFitBtn = get('analyticsLegendFit');
  const legendToggleBtn = get('analyticsLegendToggle');

  // Modals & Cart
  const modalBackdrop = get('analyticsModalBackdrop');
  const reviewModal = get('analyticsReviewModal');
  const cartModal = get('analyticsCartModal');
  const cartBtn = get('analyticsCartBtn');
  const cartBadge = get('analyticsCartBadge');
  const cartItemsNode = get('analyticsCartItems');
  const cartEmptyNode = get('analyticsCartEmpty');
  const checkoutForm = get('analyticsCheckoutForm');
  const receiptNode = get('analyticsReceipt');

  // State
  let layout = 'catalog'; // 'catalog' | 'studio'
  let activeCategory = 'all';
  let activeTimelineFilter = 'all';
  let activeSensor = 'all';
  let activeTier = 'all';
  let searchQuery = '';

  let selectedServiceId = CATALOG[0].id;
  let selectedPairingId = 'archive';
  let selectedImagingProviderId = 'auto';
  let selectedStereoMode = 'stereo';
  let studioTimeline = 'present';
  let selectedAddonIds = new Set(['gis_vector_pack', 'exec_report']);
  let lastSimulation = null;
  let simTimer = null;
  let overlayVisible = true;
  let cart = loadCart();
  let activeCartItemId = null;
  let lastReceipt = null;

  // Leaflet overlay group
  const hasLeaflet = typeof map !== 'undefined' && typeof L !== 'undefined';
  let overlayGroup = null;
  if (hasLeaflet) {
    const overlayPane = map.createPane('analytics-overlay');
    overlayPane.style.zIndex = '435';
    overlayGroup = L.featureGroup().addTo(map);
  }

  // Initialize default dates (past 30 days)
  const today = new Date();
  const past30 = new Date(today.getTime() - 30 * 86400000);
  const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  startDateInput.value = isoDate(past30);
  endDateInput.value = isoDate(today);

  function selectedService() {
    return CATALOG.find(item => item.id === selectedServiceId) || CATALOG[0];
  }

  function fmtUsd(amount) {
    return amount > 0 ? `$${Number(amount).toFixed(2)}` : 'Miễn phí';
  }

  function currentAreaKm2() {
    const km2 = window.RoiArea?.currentKm2?.();
    return Number.isFinite(km2) && km2 > 0 ? km2 : null;
  }

  function loadCart() {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function persistCart() {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch { /* storage unavailable */ }
    syncCartBadge();
  }

  function syncCartBadge() {
    cartBadge.textContent = String(cart.length);
    cartBadge.hidden = cart.length === 0;
  }

  function downloadBlob(data, filename, mime = 'application/json') {
    const blob = new Blob([JSON.stringify(data, null, 2)], {type: mime});
    const url = URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
  }

  function setLayout(nextLayout) {
    layout = nextLayout === 'studio' ? 'studio' : 'catalog';
    pane.dataset.analyticsLayout = layout;
    catalogView.hidden = layout !== 'catalog';
    studioView.hidden = layout !== 'studio';
    studioFooter.hidden = layout !== 'studio';
    backBtn.hidden = layout !== 'studio';
    openStudioBtn.hidden = layout !== 'catalog';

    const isAnalyticsActive = window.SatelliteWorkspace?.currentView?.() === 'analytics';
    document.body.classList.toggle('has-analytics-catalog', isAnalyticsActive && layout === 'catalog');
    document.body.classList.toggle('has-analytics-studio', isAnalyticsActive && layout === 'studio');

    if (layout === 'studio') {
      renderStudio();
    } else {
      renderAddonsShowcase();
    }

    if (hasLeaflet) {
      requestAnimationFrame(() => map.invalidateSize({pan: false}));
    }
  }

  function renderCategoryChips() {
    chipList.replaceChildren(...CATEGORIES.map(cat => {
      const count = cat.id === 'all'
        ? CATALOG.length
        : CATALOG.filter(item => item.category === cat.id).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'analytics-chip';
      btn.dataset.category = cat.id;
      btn.setAttribute('aria-pressed', String(cat.id === activeCategory));
      btn.append(document.createTextNode(cat.label));
      const span = document.createElement('span');
      span.className = 'analytics-chip-count';
      span.textContent = `(${count})`;
      btn.append(span);
      btn.addEventListener('click', () => {
        activeCategory = cat.id;
        renderCatalog();
      });
      return btn;
    }));
  }

  function renderAddonsShowcase() {
    addonPreselectCount.textContent = `Đã chọn ${selectedAddonIds.size} gói đi kèm`;
    addonsShowcaseGrid.replaceChildren(...ADDON_SERVICES.map(addon => {
      const label = document.createElement('label');
      label.className = 'analytics-addon-card';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = addon.id;
      input.checked = selectedAddonIds.has(addon.id);
      input.addEventListener('change', () => {
        if (input.checked) selectedAddonIds.add(addon.id);
        else selectedAddonIds.delete(addon.id);
        addonPreselectCount.textContent = `Đã chọn ${selectedAddonIds.size} gói đi kèm`;
        syncStudioTotals();
      });

      const info = document.createElement('span');
      info.className = 'analytics-addon-info';
      const top = document.createElement('span');
      top.className = 'analytics-addon-top';
      const strong = document.createElement('strong');
      strong.textContent = addon.name;
      const price = document.createElement('span');
      price.className = 'analytics-addon-price';
      price.dataset.addonPriceId = addon.id;
      price.textContent = addon.unitLabel;
      top.append(strong, price);
      const small = document.createElement('small');
      small.textContent = addon.shortDesc;
      info.append(top, small);
      label.append(input, info);
      return label;
    }));
  }

  function openServiceStudio(serviceId) {
    const svc = CATALOG.find(item => item.id === serviceId) || CATALOG[0];
    selectedServiceId = svc.id;
    selectedPairingId = svc.supportsOpenData && svc.tier === 'open' ? 'open_data' : 'archive';
    selectedImagingProviderId = 'auto';
    selectedStereoMode = svc.pricingProfile?.defaultStereoMode || 'stereo';
    // Merge recommended add-ons gently if none selected
    if (selectedAddonIds.size === 0 && svc.recommendedAddons?.length) {
      svc.recommendedAddons.forEach(id => selectedAddonIds.add(id));
    }
    clearSimulationUI();
    setLayout('studio');
    studioView.scrollTop = 0;
  }

  function renderCatalog() {
    renderCategoryChips();
    const filtered = filterCatalog(CATALOG, {
      category: activeCategory,
      sensor: activeSensor,
      timeline: activeTimelineFilter,
      tier: activeTier,
      query: searchQuery,
    });

    const hasFilters = activeCategory !== 'all' || activeSensor !== 'all' || activeTimelineFilter !== 'all' || activeTier !== 'all' || Boolean(searchQuery.trim());
    resetFiltersBtn.hidden = !hasFilters;
    resultCount.textContent = `Hiển thị ${filtered.length} / ${CATALOG.length} dịch vụ phân tích` + (hasFilters ? ' (đang lọc)' : '');

    document.querySelectorAll('[data-analytics-timeline]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.analyticsTimeline === activeTimelineFilter));
    });

    emptyFilter.hidden = filtered.length > 0;
    catalogGrid.hidden = filtered.length === 0;

    catalogGrid.replaceChildren(...filtered.map(item => {
      const card = document.createElement('article');
      card.className = 'analytics-card';
      card.dataset.serviceId = item.id;

      const media = document.createElement('div');
      media.className = 'analytics-card-media';
      const img = document.createElement('img');
      img.src = item.image;
      img.alt = item.imageAlt;
      img.width = 960;
      img.height = 540;
      img.loading = 'lazy';
      img.decoding = 'async';

      const scrim = document.createElement('div');
      scrim.className = 'analytics-card-scrim';

      const badges = document.createElement('div');
      badges.className = 'analytics-card-badges';
      const sensorPill = document.createElement('span');
      sensorPill.className = 'analytics-sensor-pill';
      sensorPill.textContent = item.sensorLabel;
      badges.append(sensorPill);
      if (item.badge) {
        const featPill = document.createElement('span');
        featPill.className = 'analytics-featured-pill';
        featPill.textContent = item.badge;
        badges.append(featPill);
      }

      const providerTag = document.createElement('span');
      providerTag.className = 'analytics-provider-tag';
      providerTag.textContent = `${item.provider} · ${item.turnaround}`;
      media.append(img, scrim, badges, providerTag);

      const body = document.createElement('div');
      body.className = 'analytics-card-body';

      const cat = document.createElement('span');
      cat.className = 'analytics-card-cat';
      cat.textContent = item.categoryLabel;

      const h4 = document.createElement('h4');
      h4.textContent = item.name;

      const summary = document.createElement('p');
      summary.className = 'analytics-card-summary';
      summary.textContent = item.summary;

      const specs = document.createElement('div');
      specs.className = 'analytics-card-specs';
      if (item.pricingProfile?.acquisitionLabel) {
        const acqTag = document.createElement('span');
        acqTag.className = 'analytics-spec-tag';
        acqTag.textContent = item.pricingProfile.acquisitionLabel;
        specs.append(acqTag);
      }
      for (const deliv of item.deliverables) {
        const tag = document.createElement('span');
        tag.className = 'analytics-spec-tag';
        tag.textContent = deliv;
        specs.append(tag);
      }

      const footer = document.createElement('div');
      footer.className = 'analytics-card-footer';

      const priceBlock = document.createElement('div');
      priceBlock.className = 'analytics-price-block';
      const priceMain = document.createElement('span');
      priceMain.className = 'analytics-price-main';
      const openRate = item.pricePerKm2 * 0.5;
      priceMain.textContent = item.supportsOpenData
        ? `Ảnh mở: $${openRate.toFixed(2)} / km²`
        : `Từ $${item.pricePerKm2.toFixed(2)} / km²`;
      const priceSub = document.createElement('span');
      priceSub.className = 'analytics-price-sub';
      priceSub.textContent = item.supportsOpenData
        ? `Ảnh VHR: $${item.pricePerKm2.toFixed(2)}/km² · Ảnh mở $0`
        : `Tối thiểu $${item.minOrderUsd}/lượt · Ảnh VHR`;
      priceBlock.append(priceMain, priceSub);

      const cta = document.createElement('button');
      cta.type = 'button';
      cta.className = 'analytics-card-cta';
      cta.textContent = 'Cấu hình →';
      cta.addEventListener('click', () => openServiceStudio(item.id));

      footer.append(priceBlock, cta);
      body.append(cat, h4, summary, specs, footer);
      card.append(media, body);
      return card;
    }));
  }

  function renderStudio() {
    const svc = selectedService();

    // Selected service banner
    const profile = svc.pricingProfile || {};
    const img = document.createElement('img');
    img.src = svc.image;
    img.alt = svc.imageAlt;
    img.width = 78;
    img.height = 58;
    const meta = document.createElement('div');
    meta.className = 'analytics-selected-meta';
    const title = document.createElement('strong');
    title.textContent = svc.name;
    const sub = document.createElement('span');
    sub.textContent = `${svc.provider} · ${svc.resolutionLabel} · ${svc.turnaround}`;
    meta.append(title, sub);
    selectedBanner.replaceChildren(img, meta);

    // Product-specific acquisition requirements & stereo selector
    acquisitionBadge.textContent = profile.acquisitionLabel || '1 ảnh đơn';
    acquisitionNote.textContent = profile.pricingNote || '';
    stereoField.hidden = profile.acquisitionMode !== 'stereo';
    syncStereoButtons();

    // Imagery pairing radio cards
    if (selectedPairingId === 'open_data' && !svc.supportsOpenData) {
      selectedPairingId = 'archive';
    }
    const autoProvider = IMAGING_PROVIDERS.find(p => p.id === 'auto');
    pairingList.replaceChildren(...IMAGERY_PAIRINGS.map(pair => {
      const disabled = pair.requiresOpenData && !svc.supportsOpenData;
      const label = document.createElement('label');
      label.className = 'analytics-pairing-row';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'analyticsPairing';
      input.value = pair.id;
      input.disabled = disabled;
      input.checked = pair.id === selectedPairingId;
      input.addEventListener('change', () => {
        selectedPairingId = pair.id;
        renderImagingProviders();
        syncStudioTotals();
      });

      const titleSpan = document.createElement('span');
      titleSpan.className = 'analytics-pairing-title';
      titleSpan.textContent = pair.name;

      const priceSpan = document.createElement('span');
      priceSpan.className = 'analytics-pairing-price';
      if (disabled) {
        priceSpan.textContent = 'Cần ảnh VHR';
      } else if (pair.discountPct > 0) {
        priceSpan.textContent = 'Ảnh $0 · -50% PT';
      } else {
        const preview = computeImageryCost(svc, pair.id, autoProvider, currentAreaKm2() || 10, selectedStereoMode);
        priceSpan.textContent = `Từ $${preview.effectiveRatePerKm2.toFixed(2)}/km²`;
      }

      const descSpan = document.createElement('span');
      descSpan.className = 'analytics-pairing-desc';
      descSpan.textContent = disabled
        ? (profile.requiresStereo
            ? 'Đo thể tích 3D bắt buộc ảnh quang học lập thể Stereo / Tri-Stereo (30–50 cm).'
            : 'Mô hình này yêu cầu ảnh quang học độ phân giải siêu cao (30–50 cm).')
        : pair.desc;

      label.append(input, titleSpan, priceSpan, descSpan);
      return label;
    }));

    renderImagingProviders();

    // Studio add-ons list
    const recSet = new Set(svc.recommendedAddons || []);
    studioAddonsList.replaceChildren(...ADDON_SERVICES.map(addon => {
      const label = document.createElement('label');
      label.className = 'analytics-studio-addon';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = addon.id;
      input.checked = selectedAddonIds.has(addon.id);
      input.addEventListener('change', () => {
        if (input.checked) selectedAddonIds.add(addon.id);
        else selectedAddonIds.delete(addon.id);
        syncStudioTotals();
      });

      const info = document.createElement('span');
      info.className = 'analytics-addon-info';
      const top = document.createElement('span');
      top.className = 'analytics-addon-top';
      const nameWrap = document.createElement('strong');
      nameWrap.append(document.createTextNode(addon.name));
      if (recSet.has(addon.id)) {
        const rec = document.createElement('span');
        rec.className = 'analytics-rec-tag';
        rec.textContent = 'Gợi ý';
        nameWrap.append(rec);
      }
      const price = document.createElement('span');
      price.className = 'analytics-addon-price';
      price.dataset.addonPriceId = addon.id;
      price.textContent = addon.unitLabel;
      top.append(nameWrap, price);
      const small = document.createElement('small');
      small.textContent = addon.shortDesc;
      info.append(top, small);
      label.append(input, info);
      return label;
    }));

    syncTimelineButtons();
    syncStudioTotals();
  }

  function renderImagingProviders() {
    const svc = selectedService();
    const list = compatibleImagingProviders(svc, selectedPairingId);
    providerField.hidden = list.length === 0;
    if (!list.length) {
      selectedImagingProviderId = 'auto';
      providerNote.hidden = true;
      return;
    }

    const active = resolveImagingProvider(svc, selectedPairingId, selectedImagingProviderId);
    selectedImagingProviderId = active ? active.id : 'auto';

    providerList.replaceChildren(...list.map(provider => {
      const label = document.createElement('label');
      label.className = 'analytics-provider-row';

      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'analyticsImagingProvider';
      input.value = provider.id;
      input.disabled = provider.disabled;
      input.checked = provider.id === selectedImagingProviderId;
      input.addEventListener('change', () => {
        selectedImagingProviderId = provider.id;
        updateProviderDelegationNote();
        syncStudioTotals();
      });

      const nameSpan = document.createElement('span');
      nameSpan.className = 'analytics-provider-name';
      nameSpan.append(document.createTextNode(provider.name));
      if (provider.isAuto) {
        const badge = document.createElement('span');
        badge.className = 'analytics-rec-tag';
        badge.textContent = 'Khuyến nghị';
        nameSpan.append(badge);
      }

      const priceSpan = document.createElement('span');
      priceSpan.className = 'analytics-provider-price';
      const costPreview = provider.disabled
        ? null
        : computeImageryCost(svc, selectedPairingId, provider, currentAreaKm2() || 10, selectedStereoMode);
      if (provider.disabled) {
        priceSpan.textContent = 'Không tương thích';
      } else if (provider.isOpenData || selectedPairingId === 'open_data') {
        priceSpan.textContent = 'Ảnh $0';
      } else {
        priceSpan.textContent = `$${costPreview.effectiveRatePerKm2.toFixed(2)}/km²`;
      }

      const metaSpan = document.createElement('span');
      metaSpan.className = 'analytics-provider-meta';
      if (provider.disabled) {
        metaSpan.textContent = provider.disabledReason;
      } else if (selectedPairingId !== 'open_data' && costPreview) {
        metaSpan.textContent = `${costPreview.formulaLabel} · ${provider.note}`;
      } else {
        metaSpan.textContent = `${provider.resolution} · ${provider.note}`;
      }

      label.append(input, nameSpan, priceSpan, metaSpan);
      return label;
    }));

    updateProviderDelegationNote();
  }

  function updateProviderDelegationNote() {
    const svc = selectedService();
    const active = resolveImagingProvider(svc, selectedPairingId, selectedImagingProviderId);
    if (selectedPairingId !== 'tasking' || !active) {
      providerNote.hidden = true;
      providerNote.textContent = '';
      return;
    }
    providerNote.hidden = false;
    providerNote.textContent = active.isAuto
      ? 'Ủy quyền nền tảng tự điều phối lệnh đặt chụp (Tasking) tới hãng vệ tinh tương thích có lượt bay sớm nhất, sau đó tự động chạy phân tích (mô phỏng).'
      : `Ủy quyền gửi lệnh đặt chụp (Tasking) trực tiếp tới ${active.name} (${active.resolution}) và tự động chuyển ảnh sang mô hình phân tích (mô phỏng).`;
  }

  function syncStereoButtons() {
    document.querySelectorAll('[data-stereo-mode]').forEach(btn => {
      btn.setAttribute('aria-checked', String(btn.dataset.stereoMode === selectedStereoMode));
    });
  }

  function syncTimelineButtons() {
    document.querySelectorAll('[data-studio-timeline]').forEach(btn => {
      btn.setAttribute('aria-checked', String(btn.dataset.studioTimeline === studioTimeline));
    });
    cadenceField.hidden = studioTimeline !== 'future';
  }

  function syncStudioTotals() {
    const svc = selectedService();
    const areaKm2 = currentAreaKm2();
    const roiText = get('workspaceRoiSummary')?.textContent?.trim() || '';
    const quote = computeQuote(svc, {
      areaKm2,
      pairingId: selectedPairingId,
      imagingProviderId: selectedImagingProviderId,
      stereoMode: selectedStereoMode,
      addonIds: [...selectedAddonIds],
      priority: prioritySelect.value,
    });

    if (roiText && areaKm2) {
      roiAreaBadge.textContent = window.RoiArea.formatKm2(areaKm2);
      roiAreaBadge.classList.add('is-ready');
      roiDesc.textContent = `Đang dùng ROI: ${roiText}`;
      footerArea.textContent = `ROI: ${window.RoiArea.formatKm2(areaKm2)}`;
    } else {
      roiAreaBadge.textContent = 'Chưa chọn ROI';
      roiAreaBadge.classList.remove('is-ready');
      roiDesc.textContent = `Chưa có ROI trên bản đồ — tạm tính theo diện tích tham chiếu 10 km² hoặc bấm "Dùng vùng mẫu" (${svc.sampleArea.label}).`;
      footerArea.textContent = 'Tạm tính mẫu: 10 km²';
    }

    const pairObj = IMAGERY_PAIRINGS.find(p => p.id === selectedPairingId) || IMAGERY_PAIRINGS[1];
    const timelineShort = {past: 'Quá khứ', present: 'Hiện tại', future: 'Định kỳ'}[studioTimeline];
    const providerShort = quote.imagingProvider ? ` · ${quote.imagingProvider.shortName}` : '';
    inputSummary.textContent = `${pairObj.name.split(' ')[0]} ${pairObj.name.split(' ')[1] || ''}${providerShort} · ${timelineShort}`;
    for (const addon of ADDON_SERVICES) {
      const priceNode = studioAddonsList.querySelector(`[data-addon-price-id="${addon.id}"]`);
      if (!priceNode) continue;
      if (addon.pricingMode === 'per_km2') {
        const val = addonPriceForArea(addon, quote.billableAreaKm2);
        priceNode.textContent = `+$${val.toFixed(0)} ($${addon.pricePerKm2.toFixed(2)}/km²)`;
      } else {
        priceNode.textContent = addon.unitLabel;
      }
    }
    addonsSummary.textContent = selectedAddonIds.size
      ? `${selectedAddonIds.size} gói đi kèm (+$${quote.addonsUsd.toFixed(2)})`
      : 'Chưa chọn gói đi kèm';
    confidenceVal.textContent = `${confidenceInput.value}%`;
    paramsSummary.textContent = `Ngưỡng ${confidenceInput.value}% · ${FORMAT_LABELS[formatSelect.value]}`;

    footerPrice.textContent = fmtUsd(quote.totalUsd);
    footerBreakdown.textContent = quote.breakdownText;
    return quote;
  }

  function applySampleRoiForSelectedService() {
    const svc = selectedService();
    const sample = svc.sampleArea;
    const modeSelect = get('selection_mode');
    if (modeSelect && modeSelect.value !== 'rectangle') {
      modeSelect.value = 'rectangle';
      modeSelect.dispatchEvent(new Event('change', {bubbles: true}));
    }
    if (typeof rectangleEditor !== 'undefined' && rectangleEditor) {
      rectangleEditor.set({
        center_lon: sample.center_lon,
        center_lat: sample.center_lat,
        width_m: sample.width_m,
        height_m: sample.height_m,
        rotation_deg: 0,
      });
      rectangleEditor.fit();
    }
    document.dispatchEvent(new Event('workspace-roi-picked'));
    syncStudioTotals();
    studioStatus.textContent = `Đã nạp vùng mẫu: ${sample.label}.`;
  }

  function clearSimulationUI() {
    if (simTimer) {
      clearTimeout(simTimer);
      simTimer = null;
    }
    lastSimulation = null;
    runResultSection.hidden = true;
    runProgressWrap.hidden = true;
    runBody.hidden = true;
    mapLegend.hidden = true;
    overlayGroup?.clearLayers();
    studioStatus.textContent = '';
  }

  function paintSimulationOverlay(service, sim) {
    if (!hasLeaflet || !overlayGroup) return;
    overlayGroup.clearLayers();
    overlayVisible = true;
    legendToggleBtn.setAttribute('aria-pressed', 'true');
    legendToggleBtn.textContent = 'Ẩn lớp';

    const geoLayer = L.geoJSON(sim.geojson, {
      pane: 'analytics-overlay',
      style: feature => ({
        color: feature.properties.color,
        weight: 2,
        fillColor: feature.properties.color,
        fillOpacity: service.simSpec.geomKind === 'grid' ? 0.42 : 0.34,
      }),
      pointToLayer: (feature, latlng) => L.circleMarker(latlng, {
        pane: 'analytics-overlay',
        radius: 6,
        color: '#0b211d',
        weight: 1.5,
        fillColor: feature.properties.color,
        fillOpacity: 0.92,
      }),
      onEachFeature: (feature, layer) => {
        const p = feature.properties;
        const metricLine = p.length_m
          ? `Chiều dài ước lượng: <b>${p.length_m} m</b>`
          : `Diện tích ước lượng: <b>${p.area_ha} ha</b>`;
        layer.bindPopup(
          `<strong>${p.label}</strong><br/>` +
          `Độ tin cậy AI: <b>${p.confidence_pct}%</b><br/>` +
          `${metricLine}<br/>` +
          `<small>Mã: ${p.id} (Mô phỏng)</small>`
        );
      },
    });
    overlayGroup.addLayer(geoLayer);

    // Update map legend
    mapTitle.textContent = service.name;
    mapCount.textContent = `${sim.summary.totalDetected} ${sim.summary.unitLabel}`;
    legendItemsNode.replaceChildren(...sim.summary.breakdown.map(row => {
      const span = document.createElement('span');
      span.className = 'analytics-legend-item';
      const dot = document.createElement('span');
      dot.className = 'analytics-swatch';
      dot.style.background = row.color;
      span.append(dot, document.createTextNode(`${row.label} (${row.count})`));
      return span;
    }));
    mapLegend.hidden = false;

    const bounds = overlayGroup.getBounds();
    if (bounds.isValid()) {
      map.fitBounds(bounds, {padding: [36, 36], maxZoom: 15});
    }
  }

  function renderSimulationReport(service, sim, quote) {
    runMeta.textContent = `${service.provider} · ROI ${sim.summary.roiAreaKm2.toLocaleString('vi-VN')} km² · Ngưỡng ${confidenceInput.value}%`;

    const kpis = [
      {label: 'Tổng phát hiện', value: `${sim.summary.totalDetected} ${sim.summary.unitLabel}`},
      {label: 'Độ tin cậy TB', value: `${sim.summary.avgConfidencePct}%`},
      {label: 'Phạm vi tác động', value: `${sim.summary.coveredHa.toLocaleString('vi-VN')} ha`},
      {label: 'Dịch vụ đi kèm', value: `${quote.selectedAddons.length} gói mở rộng`},
    ];
    kpiGrid.replaceChildren(...kpis.map(k => {
      const box = document.createElement('div');
      box.className = 'analytics-kpi';
      const sp = document.createElement('span');
      sp.textContent = k.label;
      const st = document.createElement('strong');
      st.textContent = k.value;
      box.append(sp, st);
      return box;
    }));

    breakdownChart.replaceChildren(...sim.summary.breakdown.map(row => {
      const wrap = document.createElement('div');
      wrap.className = 'analytics-bar-row';
      const head = document.createElement('div');
      head.className = 'analytics-bar-head';
      const lbl = document.createElement('span');
      lbl.className = 'analytics-bar-label';
      const sw = document.createElement('span');
      sw.className = 'analytics-swatch';
      sw.style.background = row.color;
      lbl.append(sw, document.createTextNode(row.label));
      const val = document.createElement('strong');
      val.textContent = `${row.count} (${row.pct}%)`;
      head.append(lbl, val);

      const track = document.createElement('div');
      track.className = 'analytics-bar-track';
      const fill = document.createElement('div');
      fill.className = 'analytics-bar-fill';
      fill.style.width = `${Math.max(4, row.pct)}%`;
      fill.style.background = row.color;
      track.append(fill);

      wrap.append(head, track);
      return wrap;
    }));

    const delivs = [
      `Đầu ra chính: ${service.deliverables.join(', ')} (${FORMAT_LABELS[formatSelect.value]})`,
      ...quote.selectedAddons.map(a => `Đi kèm · ${a.name}: ${a.deliverable}`),
    ];
    deliverablesList.replaceChildren(...delivs.map(text => {
      const li = document.createElement('li');
      li.textContent = text;
      return li;
    }));

    runProgressWrap.hidden = true;
    runBody.hidden = false;
    runResultSection.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  }

  async function runSimulation() {
    const svc = selectedService();
    if (!currentAreaKm2()) {
      applySampleRoiForSelectedService();
    }
    let roiGeometry = null;
    try {
      const fc = await window.RoiExport.current();
      roiGeometry = fc.features[0].geometry;
    } catch {
      const s = svc.sampleArea;
      roiGeometry = RectangleROI.geometry({
        center_lon: s.center_lon,
        center_lat: s.center_lat,
        width_m: s.width_m,
        height_m: s.height_m,
        rotation_deg: 0,
      });
    }

    const quote = syncStudioTotals();
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    runSimBtn.disabled = true;
    runResultSection.hidden = false;
    runBody.hidden = true;
    runProgressWrap.hidden = false;
    studioStatus.textContent = '';

    const finish = () => {
      const sim = generateSimulationGeoJson(svc, roiGeometry, {
        confidence: Number(confidenceInput.value),
        areaKm2: quote.areaKm2,
      });
      lastSimulation = {service: svc, sim, quote, roiGeometry};
      paintSimulationOverlay(svc, sim);
      renderSimulationReport(svc, sim, quote);
      runSimBtn.disabled = false;
      studioStatus.textContent = `Đã hoàn tất mô phỏng ${svc.name} với ${sim.summary.totalDetected} ${sim.summary.unitLabel}.`;
    };

    if (reducedMotion) {
      runProgress.value = 100;
      finish();
      return;
    }

    const stages = [
      {pct: 25, text: 'Bước 1/4 · Chuẩn hóa vùng ROI và nguồn ảnh đầu vào…'},
      {pct: 55, text: `Bước 2/4 · Chạy mô hình ${svc.provider} (${svc.resolutionLabel})…`},
      {pct: 82, text: `Bước 3/4 · Tổng hợp ${quote.selectedAddons.length} dịch vụ phân tích đi kèm…`},
      {pct: 100, text: 'Bước 4/4 · Xuất lớp vector kết quả lên bản đồ…'},
    ];
    let step = 0;
    const tick = () => {
      const current = stages[step];
      runStage.textContent = current.text;
      runProgress.value = current.pct;
      step++;
      if (step < stages.length) {
        simTimer = setTimeout(tick, 220);
      } else {
        simTimer = setTimeout(finish, 180);
      }
    };
    tick();
  }

  // Cart & Order Modals
  function openModal(target) {
    modalBackdrop.hidden = false;
    reviewModal.hidden = target !== reviewModal;
    cartModal.hidden = target !== cartModal;
  }

  function closeModal(restoreFocus = false) {
    modalBackdrop.hidden = true;
    reviewModal.hidden = true;
    cartModal.hidden = true;
    if (restoreFocus) {
      (layout === 'studio' ? addToCartBtn : cartBtn).focus();
    }
  }

  function buildOrderRecord() {
    const svc = selectedService();
    const quote = syncStudioTotals();
    const pairObj = IMAGERY_PAIRINGS.find(p => p.id === selectedPairingId) || IMAGERY_PAIRINGS[1];
    const roiText = get('workspaceRoiSummary')?.textContent?.trim() || `${svc.sampleArea.label} (mẫu 10 km²)`;
    return {
      cart_id: `anl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      simulation: true,
      created_at: new Date().toISOString(),
      order_name: svc.name,
      service: {
        id: svc.id,
        name: svc.name,
        category: svc.categoryLabel,
        provider: svc.provider,
        sensor: svc.sensorLabel,
        resolution: svc.resolutionLabel,
      },
      roi_summary: roiText,
      area_km2: quote.areaKm2,
      imagery_pairing: {
        id: pairObj.id,
        name: pairObj.name,
        acquisition_mode: svc.pricingProfile?.acquisitionMode || 'mono',
        stereo_mode: quote.stereoMode,
        scene_multiplier: quote.imageryDetail?.sceneMultiplier || 1,
        effective_rate_per_km2: quote.imageryDetail?.effectiveRatePerKm2 || 0,
        formula: quote.imageryDetail?.formulaLabel || '',
        cost_usd: quote.imageryUsd,
      },
      imaging_provider: quote.imagingProvider
        ? {
            id: quote.imagingProvider.id,
            name: quote.imagingProvider.name,
            resolution: quote.imagingProvider.resolution,
            selection_mode: quote.imagingProvider.isAuto ? 'auto' : 'manual',
            tasking_delegated: selectedPairingId === 'tasking',
          }
        : {
            id: 'workspace_existing',
            name: 'Ảnh sẵn có trong Workspace',
            resolution: svc.resolutionLabel,
            selection_mode: 'existing',
            tasking_delegated: false,
          },
      timeline: {
        mode: studioTimeline,
        label: TIMELINE_LABELS[studioTimeline],
        start_date: startDateInput.value,
        end_date: endDateInput.value,
        cadence: studioTimeline === 'future' ? CADENCE_LABELS[cadenceSelect.value] : null,
      },
      parameters: {
        confidence_pct: Number(confidenceInput.value),
        output_format: FORMAT_LABELS[formatSelect.value],
        priority: prioritySelect.value === 'rush' ? 'Ưu tiên nhanh (+25%)' : 'Tiêu chuẩn',
      },
      addons: quote.selectedAddons.map(a => ({
        id: a.id,
        name: a.name,
        pricing_mode: a.pricingMode,
        unit_label: a.unitLabel,
        price_usd: a.computedPriceUsd,
        deliverable: a.deliverable,
      })),
      pricing: {
        imagery_usd: quote.imageryUsd,
        commercial_analysis_usd: quote.commercialAnalysisUsd,
        analysis_discount_pct: quote.analysisDiscountPct,
        analysis_usd: quote.analysisUsd,
        addons_usd: quote.addonsUsd,
        rush_usd: quote.rushUsd,
        total_usd: quote.totalUsd,
        breakdown: quote.breakdownText,
      },
    };
  }

  function populateReviewModal(record) {
    get('analyticsOrderName').value = record.order_name;
    get('analyticsReviewBadge').textContent = record.service.sensor;
    get('analyticsReviewSubline').textContent = `${record.service.provider} · ${record.timeline.label}`;
    get('analyticsReviewTotal').textContent = fmtUsd(record.pricing.total_usd);
    get('analyticsReviewBreakdown').textContent = record.pricing.breakdown;
    get('analyticsSpecService').textContent = record.service.name;
    get('analyticsSpecArea').textContent = `${record.area_km2.toLocaleString('vi-VN')} km²`;
    get('analyticsSpecImagery').textContent = record.imagery_pairing.name;
    get('analyticsSpecProvider').textContent = record.imaging_provider.tasking_delegated
      ? `${record.imaging_provider.name} (Ủy quyền Tasking)`
      : record.imaging_provider.name;
    get('analyticsSpecTimeline').textContent = record.timeline.cadence
      ? `${record.timeline.label} (${record.timeline.cadence})`
      : `${record.timeline.start_date} → ${record.timeline.end_date}`;
    get('analyticsSpecAddons').textContent = record.addons.length
      ? `${record.addons.length} gói (${record.addons.map(a => a.name).join(', ')})`
      : 'Không chọn gói đi kèm';
    get('analyticsSpecFormat').textContent = record.parameters.output_format;
  }

  function renderCartModal(showReceipt = false) {
    receiptNode.hidden = !showReceipt;
    if (showReceipt) {
      cartEmptyNode.hidden = true;
      cartItemsNode.hidden = true;
      checkoutForm.hidden = true;
      return;
    }
    const isEmpty = cart.length === 0;
    cartEmptyNode.hidden = !isEmpty;
    cartItemsNode.hidden = isEmpty;
    checkoutForm.hidden = isEmpty;

    cartItemsNode.replaceChildren(...cart.map(item => {
      const card = document.createElement('div');
      card.className = 'tasking-cart-item';
      const head = document.createElement('div');
      head.className = 'analytics-cart-item-head';
      const name = document.createElement('strong');
      name.textContent = item.order_name;
      const price = document.createElement('span');
      price.className = 'tasking-offer-tier' + (item.pricing.total_usd === 0 ? ' is-free' : '');
      price.textContent = fmtUsd(item.pricing.total_usd);
      head.append(name, price);

      const meta = document.createElement('p');
      meta.className = 'hint';
      const providerLabel = item.imaging_provider?.name ? ` · ${item.imaging_provider.name}` : '';
      meta.textContent = `${item.service.provider} · ${item.area_km2.toLocaleString('vi-VN')} km² · ${item.imagery_pairing.name}${providerLabel}`;

      const addonsMeta = document.createElement('p');
      addonsMeta.className = 'hint';
      addonsMeta.textContent = item.addons.length
        ? `Đi kèm (${item.addons.length}): ${item.addons.map(a => a.name).join(' · ')}`
        : 'Không có dịch vụ đi kèm';

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'workspace-quiet analytics-cart-remove';
      removeBtn.textContent = 'Xóa khỏi giỏ';
      removeBtn.addEventListener('click', () => {
        cart = cart.filter(entry => entry.cart_id !== item.cart_id);
        persistCart();
        renderCartModal(false);
      });

      card.append(head, meta, addonsMeta, removeBtn);
      return card;
    }));

    const total = cart.reduce((sum, item) => sum + (Number(item.pricing.total_usd) || 0), 0);
    get('analyticsCartCountText').textContent = `${cart.length} gói`;
    get('analyticsCartSubtotal').textContent = fmtUsd(total);
    get('analyticsCartTotal').textContent = fmtUsd(total);
  }

  // Event Listeners
  searchInput.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderCatalog();
  });
  sensorFilter.addEventListener('change', () => {
    activeSensor = sensorFilter.value;
    renderCatalog();
  });
  tierFilter.addEventListener('change', () => {
    activeTier = tierFilter.value;
    renderCatalog();
  });
  const resetAllFilters = () => {
    activeCategory = 'all';
    activeTimelineFilter = 'all';
    activeSensor = 'all';
    activeTier = 'all';
    searchQuery = '';
    searchInput.value = '';
    sensorFilter.value = 'all';
    tierFilter.value = 'all';
    renderCatalog();
  };
  resetFiltersBtn.addEventListener('click', resetAllFilters);
  emptyResetBtn.addEventListener('click', resetAllFilters);

  document.querySelectorAll('[data-analytics-timeline]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.analyticsTimeline;
      activeTimelineFilter = activeTimelineFilter === val ? 'all' : val;
      renderCatalog();
    });
  });

  heroCta.addEventListener('click', () => openServiceStudio(selectedServiceId));
  openStudioBtn.addEventListener('click', () => setLayout('studio'));
  backBtn.addEventListener('click', () => setLayout('catalog'));

  drawRoiBtn.addEventListener('click', () => {
    const rectTool = document.querySelector('#roiTools [data-tool="rectangle"]');
    if (rectTool) rectTool.click();
    studioStatus.textContent = 'Kéo trên bản đồ bên phải để vẽ vùng ROI phân tích (nhấn Esc để hủy).';
  });
  sampleRoiBtn.addEventListener('click', applySampleRoiForSelectedService);

  document.querySelectorAll('[data-stereo-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      selectedStereoMode = btn.dataset.stereoMode;
      syncStereoButtons();
      renderStudio();
    });
  });

  document.querySelectorAll('[data-studio-timeline]').forEach(btn => {
    btn.addEventListener('click', () => {
      studioTimeline = btn.dataset.studioTimeline;
      syncTimelineButtons();
      syncStudioTotals();
    });
  });

  confidenceInput.addEventListener('input', syncStudioTotals);
  formatSelect.addEventListener('change', syncStudioTotals);
  prioritySelect.addEventListener('change', syncStudioTotals);
  cadenceSelect.addEventListener('change', syncStudioTotals);

  runSimBtn.addEventListener('click', runSimulation);

  downloadGeoJsonBtn.addEventListener('click', () => {
    if (!lastSimulation) return;
    downloadBlob(lastSimulation.sim.geojson, `phan-tich-${lastSimulation.service.id}.geojson`, 'application/geo+json');
  });
  downloadReportBtn.addEventListener('click', () => {
    if (!lastSimulation) return;
    const report = {
      simulation: true,
      generated_at: new Date().toISOString(),
      service: lastSimulation.service.name,
      provider: lastSimulation.service.provider,
      summary: lastSimulation.sim.summary,
      pricing: lastSimulation.quote,
      deliverables: lastSimulation.quote.selectedAddons.map(a => a.deliverable),
    };
    downloadBlob(report, `bao-cao-${lastSimulation.service.id}.json`);
  });

  legendFitBtn.addEventListener('click', () => {
    if (!hasLeaflet || !overlayGroup) return;
    const bounds = overlayGroup.getBounds();
    if (bounds.isValid()) map.fitBounds(bounds, {padding: [36, 36], maxZoom: 15});
  });
  legendToggleBtn.addEventListener('click', () => {
    if (!hasLeaflet || !overlayGroup) return;
    overlayVisible = !overlayVisible;
    if (overlayVisible) overlayGroup.addTo(map);
    else map.removeLayer(overlayGroup);
    legendToggleBtn.setAttribute('aria-pressed', String(overlayVisible));
    legendToggleBtn.textContent = overlayVisible ? 'Ẩn lớp' : 'Hiện lớp';
  });

  addToCartBtn.addEventListener('click', () => {
    const record = buildOrderRecord();
    cart.push(record);
    activeCartItemId = record.cart_id;
    persistCart();
    populateReviewModal(record);
    openModal(reviewModal);
    get('analyticsReviewTitle').focus();
  });

  get('analyticsOrderName').addEventListener('input', () => {
    const item = cart.find(entry => entry.cart_id === activeCartItemId);
    if (item) {
      item.order_name = get('analyticsOrderName').value.trim() || item.service.name;
      persistCart();
    }
  });
  get('analyticsCloseReview').addEventListener('click', () => closeModal(true));
  get('analyticsGoToCart').addEventListener('click', () => {
    renderCartModal(false);
    openModal(cartModal);
    get('analyticsCartTitle').focus();
  });
  get('analyticsExportSingleJson').addEventListener('click', () => {
    const item = cart.find(entry => entry.cart_id === activeCartItemId) || buildOrderRecord();
    downloadBlob(item, `don-phan-tich-${item.service.id}.json`);
    closeModal(true);
  });

  cartBtn.addEventListener('click', () => {
    renderCartModal(false);
    openModal(cartModal);
    get('analyticsCartTitle').focus();
  });
  get('analyticsCartClose').addEventListener('click', () => closeModal(true));
  get('analyticsCartClear').addEventListener('click', () => {
    cart = [];
    activeCartItemId = null;
    persistCart();
    renderCartModal(false);
  });

  checkoutForm.addEventListener('submit', event => {
    event.preventDefault();
    if (!cart.length) return;
    const now = new Date();
    const orderCode = `ANL-${now.toISOString().slice(0, 10).replaceAll('-', '')}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const totalUsd = cart.reduce((sum, item) => sum + (Number(item.pricing.total_usd) || 0), 0);
    const paymentCode = get('analyticsPaymentMethod').value;
    lastReceipt = {
      simulation: true,
      order_code: orderCode,
      created_at: now.toISOString(),
      project: get('analyticsBuyerProject').value.trim() || 'Đơn phân tích vệ tinh',
      contact_email: get('analyticsBuyerEmail').value.trim() || null,
      payment_method: paymentCode,
      payment_label: PAYMENT_LABELS[paymentCode],
      item_count: cart.length,
      estimated_total_usd: Number(totalUsd.toFixed(2)),
      items: cart,
    };
    downloadBlob(lastReceipt, `bien-nhan-phan-tich-${orderCode}.json`);
    cart = [];
    activeCartItemId = null;
    persistCart();
    get('analyticsReceiptMeta').textContent =
      `Mã đơn ${orderCode} · ${lastReceipt.item_count} gói phân tích · ${fmtUsd(totalUsd)} (${PAYMENT_LABELS[paymentCode]}). Biên nhận JSON đã được tải về.`;
    renderCartModal(true);
    studioStatus.textContent = `Đã xác nhận đơn phân tích mô phỏng ${orderCode}.`;
  });

  get('analyticsReceiptClose').addEventListener('click', () => closeModal(true));
  get('analyticsReceiptDownload').addEventListener('click', () => {
    if (lastReceipt) downloadBlob(lastReceipt, `bien-nhan-phan-tich-${lastReceipt.order_code}.json`);
  });

  modalBackdrop.addEventListener('click', event => {
    if (event.target === modalBackdrop) closeModal(true);
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || modalBackdrop.hidden) return;
    event.preventDefault();
    closeModal(true);
  });

  // Sync with workspace view transitions & ROI updates
  document.addEventListener('workspace-view-changed', event => {
    const view = event.detail?.view;
    const isAnalytics = view === 'analytics';
    document.body.classList.toggle('has-analytics-catalog', isAnalytics && layout === 'catalog');
    document.body.classList.toggle('has-analytics-studio', isAnalytics && layout === 'studio');
    if (isAnalytics && layout === 'studio') {
      syncStudioTotals();
    }
    if (hasLeaflet && overlayGroup) {
      if (isAnalytics && layout === 'studio' && lastSimulation && overlayVisible) {
        overlayGroup.addTo(map);
      } else if (!isAnalytics && map.hasLayer(overlayGroup)) {
        map.removeLayer(overlayGroup);
      }
    }
  });

  document.addEventListener('workspace-roi-picked', () => {
    if (layout === 'studio') syncStudioTotals();
  });
  const roiSummaryNode = get('workspaceRoiSummary');
  if (roiSummaryNode) {
    new MutationObserver(() => {
      if (layout === 'studio') syncStudioTotals();
    }).observe(roiSummaryNode, {childList: true, characterData: true, subtree: true});
  }

  // Initial render
  syncCartBadge();
  renderCatalog();
  renderAddonsShowcase();
  if (window.SatelliteWorkspace?.currentView?.() === 'analytics') {
    setLayout('catalog');
  }
})();
