// Full workspace in an isolated headless Chrome; fixture APIs, no live providers.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const root = path.resolve(__dirname, '../..');
const output = path.join(root, 'downloads/roi-inline-acceptance');
fs.mkdirSync(output, {recursive:true});
const downloadDir=fs.mkdtempSync(path.join(output,'downloads-'));
const errors=[], requests=[], API='/api/matched-frame';
const geometry={type:'Polygon',coordinates:[[[105,12],[105.02,12],[105.02,12.02],[105,12.02],[105,12]]]};
const scene=i=>({scene_token:`scene-${i}`,asset_id:`fixture/scene-${i}`,date:'2026-12-01',timestamp:'2026-12-01T03:00:00Z',platform:'Sentinel-2A',tile:'48PXS',eligible:true,band_coverage_pct:100,roi_cloud_pct:0,roi_shadow_pct:0,roi_cloud_shadow_pct:0,footprint:geometry,warnings:[],preview_url:`${API}/searches/search-1/scenes/scene-${i}/preview`});
const catalogue={search_id:'catalog-1',total:50,offset:0,limit:50,parameters:{source:'gee',dataset:'sentinel2',selection_mode:'point',cloud_min:0,cloud_max:100,start_date:'2026-11-01',end_date:'2026-12-01'},scenes:Array.from({length:50},(_,i)=>({...scene(i),snapshot_index:i,thumbnail_url:`/api/scene-catalog/catalog-1/thumbnail/${i}`,download_url:`/api/scene-catalog/catalog-1/download/${i}`,full_scene_download_url:`/api/scene-catalog/catalog-1/download/${i}?extent=scene`,map_preview:{scene_bounds:{west:104,south:11,east:106,north:13},url:`/api/scene-catalog/catalog-1/map-preview/${i}`,bounds:{west:105,south:12,east:105.02,north:12.02}}}))};
const sar={results:Array.from({length:50},(_,i)=>({...scene(i),scene_id:`SAR-${i}`,orbit_pass:i<25?'ASCENDING':'DESCENDING',bands:['VV','VH'],scale_m:10,coverage_pct:100-i/10,scenes:[],download_url:`/api/s1gee/download?scene_ids=SAR-${i}`,preview_url:`/api/sar/${i}/thumbnail`,
  map_preview:i<2?{url:`/api/s1gee/map-preview/test/${i}`,bands:['VV','VH'],bounds:{west:105,south:12,east:105.02,north:12.02}}:undefined}))};
const setup=kind=>`window.addEventListener('DOMContentLoaded',()=>{ ${kind==='empty' ? '' : "$('lon').value='105';$('lat').value='12';$('radius_m').value='2000';$('lat').dispatchEvent(new Event('input',{bubbles:true}));"}$('start_date').value='2026-11-01';$('end_date').value='2026-12-01';
${kind==='catalog'?`renderSceneCatalog(${JSON.stringify(catalogue)});SatelliteWorkspace.showView('results');`:kind==='sar'?`renderS1OrbitResults(${JSON.stringify(sar)},searchGeneration);$('result').style.display='block';SatelliteWorkspace.showView('results');`:kind==='matched'?`$('selection_mode').value='reference';$('selection_mode').dispatchEvent(new Event('change'));$('mfResultMode').value='list';`:''}
window.fixtureReady=true;});`;
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/__basemap/unavailable/')) {res.writeHead(403);res.end();return;}
  if(url.pathname.endsWith('/map-preview/1')) await new Promise(resolve=>setTimeout(resolve,500));
  if(url.pathname.endsWith('/map-preview/24')) {res.writeHead(503);res.end();return;}
  if(url.pathname.startsWith('/__basemap/')||url.pathname.endsWith('/thumbnail')||url.pathname.includes('/thumbnail/')||url.pathname.endsWith('/preview')||url.pathname.includes('/map-preview/')) {
    res.setHeader('content-type','image/svg+xml');res.end('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#1d4d48"/><path d="M0 450L130 210L240 350L390 40L512 240V512H0" fill="#6a9c65"/><path d="M170 0Q470 180 170 512" fill="none" stroke="#4395c3" stroke-width="38"/><text x="30" y="475" fill="white" font-size="24">Fixture preview</text></svg>');return;
  }
  if(url.pathname.startsWith('/api/')) {
    let raw='';for await(const chunk of req) raw+=chunk;
    const body=req.headers['content-type']?.includes('application/json')&&raw?JSON.parse(raw):null;
    requests.push({method:req.method,url:req.url,body});
    let data={};
    if(url.pathname==='/api/admin/provinces')data={provinces:[{id:'hn',name:'Hà Nội'}]};
    if(url.pathname==='/api/admin/provinces/hn')data={type:'Feature',properties:{id:'hn',name:'Hà Nội'},geometry};
    if(url.pathname==='/api/admin/provinces-geojson')data={type:'FeatureCollection',features:[
      {type:'Feature',properties:{id:'hn',name:'Hà Nội'},geometry},
    ]};
    if(url.pathname==='/api/admin/communes')data={communes:[{id:'c1',name:'Hoàn Kiếm',province_name:'Hà Nội'}]};
    if(url.pathname==='/api/admin/communes/c1')data={type:'Feature',properties:{id:'c1',name:'Hoàn Kiếm',province_name:'Hà Nội'},geometry};
    if(url.pathname==='/api/s2/scenes'){
      const pid='0a9798ab-9366-4fa3-80e7-eaae981d7dcf';
      data={count:1,s2_level:url.searchParams.get('s2_level')||'l2a',bbox:[104.9,11.9,105.1,12.1],products:[
        {id:pid,name:'S2B_MSIL2A_20261201T030000_N0511_R032_T48PXS_20261201T060000.SAFE',date:'2026-12-01',size_gb:0.82,online:true,cog:true,tile:'48PXS',cloud_pct:4.2,thumbnail_url:`/api/cdse/thumbnail/${pid}`,footprint:geometry,map_preview:{url:'/api/provider/map-preview/s2tok/0',bounds:{west:105,south:12,east:105.02,north:12.02},scene_bounds:{west:104.8,south:11.8,east:105.2,north:12.2},has_roi:true}},
      ]};
    }
    if(url.pathname==='/api/s1/ocn/scenes'){
      const pid='11111111-2222-3333-4444-555555555555';
      data={count:1,bbox:[104.9,11.9,105.1,12.1],products:[
        {id:pid,name:'S1C_IW_OCN__2SDV_20261201T085004_20261201T085029_010885_015CC4_6E2C.SAFE',date:'2026-12-01',timestamp:'2026-12-01T08:50:04Z',size_gb:0.04,online:true,cog:false,track:12,orbit_direction:'ASCENDING',polarization:'VV+VH',operational_mode:'IW',thumbnail_url:`/api/cdse/thumbnail/${pid}`,footprint:geometry,map_preview:{url:'/api/provider/map-preview/ocntok/0',bounds:{west:105,south:12,east:105.02,north:12.02},scene_bounds:{west:104.8,south:11.8,east:105.2,north:12.2},has_roi:true}},
      ]};
    }
    if(url.pathname==='/api/s1/raw/scenes'){
      const pid='66666666-7777-8888-9999-aaaaaaaaaaaa';
      data={count:1,products:[
        {id:pid,name:'S1C_IW_RAW__0SDV_20261201T085004_20261201T085029_010885_015CC4_AAAA.SAFE',date:'2026-12-01',timestamp:'2026-12-01T08:50:04Z',size_gb:1.45,online:true,cog:false,orbit_direction:'ASCENDING',polarization:'VV+VH',thumbnail_url:`/api/cdse/thumbnail/${pid}`,footprint:geometry,map_preview:{url:'/api/provider/map-preview/rawtok/0',bounds:{west:105,south:12,east:105.02,north:12.02},scene_bounds:{west:104.8,south:11.8,east:105.2,north:12.2},has_roi:true}},
      ]};
    }
    if(url.pathname==='/api/scene-catalog' && req.method==='POST')data={...catalogue,parameters:body};
    if(url.pathname==='/api/scene-catalog/catalog-1' && url.searchParams.get('sort')==='cloud')data={...catalogue,sort:'cloud',scenes:catalogue.scenes.toReversed()};
    if(url.pathname==='/api/tasks')data={items:[],total:0,counts:{active:0,finished:0}};
    if(url.pathname==='/api/tasking/satellites'){
      const provider=url.searchParams.get('provider');
      const catalog={
        planet:[{id:'planet:50004',name:'SKYSAT-C2',norad:50004},{id:'planet:50005',name:'PELICAN-2',norad:50005}],
        iceye:[{id:'iceye:55002',name:'ICEYE-X2',norad:55002},{id:'iceye:55010',name:'ICEYE-X10',norad:55010}],
        umbra:[{id:'umbra:59001',name:'UMBRA-04',norad:59001},{id:'umbra:59002',name:'UMBRA-05',norad:59002}],
        synspective:[{id:'synspective:60001',name:'STRIX-1',norad:60001},{id:'synspective:60002',name:'STRIX-3',norad:60002}],
      };
      data={provider,name:provider,sensor:provider==='planet'?'optical':'sar',satellites:catalog[provider]||[]};
    }
    if(url.pathname==='/api/tasking/pricing'){
      const area=body?.area_km2 ?? 16.0;
      const isSar=body?.sensor==='sar';
      const modes=body?.modes||{};
      const billableFor=(minA)=>Math.max(area,minA);
      const iceyeMode=modes.iceye||'spot_50cm';
      const iceyeRates={
        spot_fine_25cm:{rate:42.0,min:25,label:'Spot Fine · 25 cm',res:'25 cm class · Spot Fine X-band'},
        spot_50cm:{rate:28.5,min:25,label:'Spot · 50 cm',res:'50 cm class · Spot X-band'},
        strip_3m:{rate:14.0,min:25,label:'Strip · 3 m',res:'3 m class · Stripmap X-band'},
        scan_15m:{rate:8.0,min:100,label:'Scan · 15 m',res:'15 m class · ScanSAR X-band'},
      }[iceyeMode]||{rate:28.5,min:25,label:'Spot · 50 cm',res:'50 cm class · Spot X-band'};
      const planetMode=modes.planet||'skysat_50cm';
      const planetRate=planetMode==='planetscope_3m'?{rate:2.5,min:25,label:'PlanetScope · 3 m',res:'3 m class · SuperDove'}:{rate:12.0,min:25,label:'SkySat · 50 cm',res:'50 cm class · SkySat'};
      data=isSar?{
        sensor:'sar',area_km2:area,configured_apis:['skyfi'],
        quotes:{
          esa_sar:{provider_id:'esa_sar',mode_id:modes.esa_sar||'iw_10m',mode_label:'IW · 10 m',resolution_label:'10 m · C-band IW (Copernicus)',price_per_km2:0,billable_area_km2:area,min_area_km2:0,max_area_km2:null,total_usd:0,currency:'USD',pricing_source:'open_data',is_live:true,source_label:'Dữ liệu mở (Miễn phí)',warning:null},
          iceye:{provider_id:'iceye',mode_id:iceyeMode,mode_label:iceyeRates.label,resolution_label:iceyeRates.res,price_per_km2:iceyeRates.rate,billable_area_km2:billableFor(iceyeRates.min),min_area_km2:iceyeRates.min,max_area_km2:1000,total_usd:Number((iceyeRates.rate*billableFor(iceyeRates.min)).toFixed(2)),currency:'USD',pricing_source:'skyfi_api',is_live:true,source_label:'SkyFi Pricing API',warning:null},
          umbra:{provider_id:'umbra',mode_id:modes.umbra||'spot_1m',mode_label:'Spotlight · 1 m',resolution_label:'1 m class · Umbra Spotlight',price_per_km2:27,billable_area_km2:billableFor(25),min_area_km2:25,max_area_km2:100,total_usd:Number((27*billableFor(25)).toFixed(2)),currency:'USD',pricing_source:'reference',is_live:false,source_label:'Giá tham chiếu theo km²',warning:null},
          synspective:{provider_id:'synspective',mode_id:modes.synspective||'stripmap_3m',mode_label:'Stripmap · 3 m',resolution_label:'3 m class · StriX Stripmap',price_per_km2:16,billable_area_km2:billableFor(25),min_area_km2:25,max_area_km2:1000,total_usd:Number((16*billableFor(25)).toFixed(2)),currency:'USD',pricing_source:'reference',is_live:false,source_label:'Giá tham chiếu theo km²',warning:null},
        },
      }:{
        sensor:'optical',area_km2:area,configured_apis:['skyfi'],
        quotes:{
          esa_optical:{provider_id:'esa_optical',mode_id:'ms_10m',mode_label:'Đa phổ · 10 m',resolution_label:'10 m · Đa phổ (Copernicus)',price_per_km2:0,billable_area_km2:area,min_area_km2:0,max_area_km2:null,total_usd:0,currency:'USD',pricing_source:'open_data',is_live:true,source_label:'Dữ liệu mở (Miễn phí)',warning:null},
          usgs:{provider_id:'usgs',mode_id:'oli_30m',mode_label:'Đa phổ / Nhiệt · 30 m',resolution_label:'30 m · Đa phổ / Nhiệt',price_per_km2:0,billable_area_km2:area,min_area_km2:0,max_area_km2:null,total_usd:0,currency:'USD',pricing_source:'open_data',is_live:true,source_label:'Dữ liệu mở (Miễn phí)',warning:null},
          planet:{provider_id:'planet',mode_id:planetMode,mode_label:planetRate.label,resolution_label:planetRate.res,price_per_km2:planetRate.rate,billable_area_km2:billableFor(planetRate.min),min_area_km2:planetRate.min,max_area_km2:500,total_usd:Number((planetRate.rate*billableFor(planetRate.min)).toFixed(2)),currency:'USD',pricing_source:'skyfi_api',is_live:true,source_label:'SkyFi Pricing API',warning:null},
        },
      };
    }
    if(url.pathname==='/api/tasking/opportunities'){
      const start=body.start_date+'T14:30:00Z';
      const track={type:'MultiLineString',coordinates:[[[104.9,11.9],[105.1,12.1]]]};
      const ids=body.satellites;
      const isCommercial=ids.some(id=>id.includes(':'));
      const isSar=ids.every(id=>id.startsWith('s1')||id.startsWith('iceye:')||id.startsWith('umbra:')||id.startsWith('synspective:'));
      const plannedId=isCommercial?ids[0]:(isSar?'s1c':'s2b');
      const predictedId=isCommercial?(ids[1]||ids[0]):(isSar?'s1d':'s2c');
      const label=id=>({s1c:'Sentinel-1C',s1d:'Sentinel-1D',s2a:'Sentinel-2A',s2b:'Sentinel-2B',s2c:'Sentinel-2C',l8:'Landsat 8',l9:'Landsat 9','iceye:55002':'ICEYE-X2','iceye:55010':'ICEYE-X10','planet:50004':'SKYSAT-C2','planet:50005':'PELICAN-2'}[id]||id);
      data={
        total:2,warnings:[],
        satellites:[
          {satellite_id:plannedId,name:label(plannedId),track,time:start,epoch:start,direction:'ascending',distance_km:30},
          {satellite_id:predictedId,name:label(predictedId),track,time:start,epoch:start,direction:'descending',distance_km:45},
        ],
        opportunities:[
          {id:1,satellite_id:plannedId,kind:isCommercial?'predicted':'planned',start,end:isCommercial?null:body.start_date+'T14:32:00Z',mode:isCommercial?null:(isSar?'IW':'NOBS'),distance_km:isCommercial?30:null,track,footprint:isCommercial?null:geometry,direction:'ascending'},
          {id:2,satellite_id:predictedId,kind:'predicted',start,end:null,distance_km:45,track,footprint:null,direction:'descending'},
        ],
      };
    }
    if(url.pathname===`${API}/references`)data={reference_id:'reference-1',metadata:{crs:'EPSG:32648',transform:[10,0,500000,0,-10,1300000],width:200,height:200,band_descriptions:['B4'],dtype:'float32',linear_units:'metre'},footprint_geojson:geometry,compatible_grid_modes:['match_extent','match_grid'],warnings:[]};
    if(url.pathname===`${API}/searches`)data={search_id:'search-1',total:50,offset:0,limit:50,parameters:body,scenes:Array.from({length:50},(_,i)=>scene(i))};
    if(url.pathname===`${API}/preflight`)data={preflight_version:2,preflight_id:'preflight-1',digest:'fixture-digest',can_start:true,blocking_reason:null,selection_quality:null,output_grid:{crs:'EPSG:32648',transform:[10,0,500000,0,-10,1300000],width:200,height:200,units:'metre'},estimate:{uncompressed_bytes:1920000,disk_reserve_bytes:536870912},warnings:[]};
    res.setHeader('content-type','application/json');res.end(JSON.stringify(data));return;
  }
  if(url.pathname.startsWith('/__case/')) {
    const kind = url.pathname.split('/').at(-1);
    const failedImagery = kind === 'basemap-fallback' || kind === 'basemap-wayback';
    const html=fs.readFileSync(path.join(root,'static/index.html'),'utf8')
      .replace('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', failedImagery ? '/__basemap/unavailable/{z}/{y}/{x}' : '/__basemap/{z}/{y}/{x}')
      .replace('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}','/__basemap/streets/{z}/{y}/{x}')
      .replace('https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}','/__basemap/topo/{z}/{y}/{x}')
      .replace('https://tile.openstreetmap.org/{z}/{x}/{y}.png','/__basemap/fallback/{z}/{x}/{y}.png')
      .replace('https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png','/__basemap/carto/{z}/{x}/{y}.png')
      .replace('https://wayback.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/WMTS/1.0.0/default028mm/MapServer/tile/12718/{z}/{y}/{x}', kind === 'basemap-fallback' ? '/__basemap/unavailable/wayback/{z}/{y}/{x}' : '/__basemap/wayback/{z}/{y}/{x}')
      .replace('</body>',`<script>${setup(failedImagery ? 'empty' : kind)}</script></body>`);
    res.setHeader('content-type','text/html; charset=utf-8');res.end(html);return;
  }
  const file=path.join(root,'static',url.pathname);
  if(!file.startsWith(path.join(root,'static')+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return;}
  res.setHeader('content-type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':'image/png');res.end(fs.readFileSync(file));
});
async function until(check){const end=Date.now()+20000;while(Date.now()<end){if(await check())return;await new Promise(r=>setTimeout(r,50));}throw Error('Browser check timed out');}
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const profile=fs.mkdtempSync(path.join(output,'chrome-'));
  const browser=spawn('C:/Program Files/Google/Chrome/Application/chrome.exe',['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--remote-debugging-address=127.0.0.1','--remote-debugging-port=0',`--user-data-dir=${profile}`,'about:blank'],{windowsHide:true,stdio:'ignore'});
  let socket;
  try {
    let port;
    await until(() => {
      try {
        port = fs.readFileSync(path.join(profile,'DevToolsActivePort'),'utf8').split('\n')[0];
        return /^\d+$/.test(port);
      } catch (error) {
        if (!['ENOENT', 'EBUSY'].includes(error.code)) throw error;
        return false;
      }
    });
    const targets=await(await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    socket=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await once(socket,'open');
    let seq=0;const pending=new Map();
    socket.addEventListener('message',event=>{const p=JSON.parse(event.data);if(p.id){const pair=pending.get(p.id);pending.delete(p.id);p.error?pair.reject(Error(JSON.stringify(p.error))):pair.resolve(p.result);}if(p.method==='Runtime.exceptionThrown'){const detail=p.params.exceptionDetails;errors.push(detail.exception?.description || detail.text);}});
    const cdp=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}));});
    const read=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);return r.result.value;};
    const node=async selector=>{const {root:doc}=await cdp('DOM.getDocument');return (await cdp('DOM.querySelector',{nodeId:doc.nodeId,selector})).nodeId;};
    const click=async selector=>{const nodeId=await node(selector);assert.ok(nodeId,selector);await cdp('DOM.scrollIntoViewIfNeeded',{nodeId});const {model}=await cdp('DOM.getBoxModel',{nodeId});const q=model.content,x=(q[0]+q[2]+q[4]+q[6])/4,y=(q[1]+q[3]+q[5]+q[7])/4;await cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x,y});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x,y});};
    const screenshot=async name=>{await new Promise(resolve=>setTimeout(resolve,200));const r=await cdp('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(output,name+'.png'),Buffer.from(r.data,'base64'));};
    const navigate=async kind=>{await cdp('Page.navigate',{url:`http://127.0.0.1:${server.address().port}/__case/${kind}`});await until(()=>read('window.fixtureReady===true')).catch(error=>{throw Error(`${kind}: ${error.message}. Exceptions: ${errors.join(', ')}`);});};
    await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await cdp('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});
    const view = () => read('JSON.stringify([map.getCenter(), map.getZoom()])');
    await navigate('basemap-wayback');
    await until(()=>read("[...document.querySelectorAll('img.leaflet-tile[src*=\"/__basemap/wayback/\"]')].some(tile => tile.naturalWidth > 0)"));
    assert.equal(await read('map.hasLayer(waybackImagery) && !map.hasLayer(esriImagery)'),true);
    assert.deepEqual(JSON.parse(await view()),[{lat:16,lng:107},6]);
    await navigate('basemap-fallback');
    await until(()=>read("[...document.querySelectorAll('img.leaflet-tile[src*=\"/__basemap/fallback/\"]')].some(tile => tile.naturalWidth > 0)"));
    assert.equal(await read("map.hasLayer(fallbackBasemap) && !map.hasLayer(layers['Vệ tinh (Esri)'])"),true);
    assert.deepEqual(JSON.parse(await view()),[{lat:16,lng:107},6]);
    await navigate('empty');
    const chooseSource = (field,value) => click(`.source-panel label:has(input[name="${field}"][value="${value}"])`);
    const visibleMenus = "[...document.querySelectorAll('.source-panel select')].filter(s=>s.checkVisibility()).length";
    assert.equal(await read(visibleMenus),0);
    assert.equal(await read("$('dataset').value"),'sentinel2');
    await chooseSource('s2ProcessingLevel','l1c');
    await chooseSource('mfPlatform','B');
    assert.deepEqual(await read("[S2Layers.request().s2_level,MatchedFrame.platform()]"),['l1c','B']);
    await chooseSource('imageKind','sar');
    await chooseSource('mfPlatform','D');
    await chooseSource('downloadSource','cdse');
    await chooseSource('radarLevel','s1ocn');
    await chooseSource('mfPlatform','D');
    assert.equal(await read("$('dataset').value==='s1ocn' && $('mfPlatform').value==='D'"),true);
    await chooseSource('radarLevel','s1slc');
    await chooseSource('slc_mode','pairs');
    await chooseSource('mfPlatform','C');
    assert.equal(await read("$('dataset').value==='s1slc' && $('slcPairOptions').checkVisibility() && $('mfPlatform').value==='C'"),true);
    await chooseSource('downloadSource','s3');
    await chooseSource('radarLevel','s1ocn');
    assert.equal(await read("$('dataset').value==='s1ocn'"),true);
    await chooseSource('radarLevel','s1raw');
    await chooseSource('mfPlatform','D');
    assert.equal(await read("$('dataset').value==='s1raw' && $('mfPlatform').value==='D'"),true);
    await chooseSource('imageSource','iceye');
    await chooseSource('iceyeProduct','CSI');
    await chooseSource('imageSource','umbra');
    await chooseSource('umbraProduct','SICD');
    assert.deepEqual(await read("[$('umbraProduct').value,$('iceyeProduct').value]"),['SICD','CSI']);
    await chooseSource('imageKind','environment');
    await chooseSource('imageSource','s5p');
    await chooseSource('s5p_product','CH4');
    assert.equal(await read("$('s5p_product').value"),'CH4');
    await chooseSource('imageKind','elevation');
    await chooseSource('imageSource','dem_copernicus');
    assert.equal(await read("$('dataset').value==='dem_copernicus' && !$('dateSelection').checkVisibility()"),true);
    await chooseSource('imageKind','optical');
    assert.deepEqual(await read("[$('dataset').value,$('s2ProcessingLevel').value,$('mfPlatform').value,document.querySelector('[name=mfPlatform]:checked').value]"),['sentinel2','l1c','B','B']);
    await chooseSource('imageSource','s3');
    await chooseSource('s3_product_type','SL_2_LST');
    await chooseSource('mfPlatform','B');
    assert.equal(await read("$('s3_product_type').value==='SL_2_LST' && $('mfPlatform').value==='B'"),true);
    assert.equal(await read(visibleMenus),0);
    await navigate('empty');
    assert.equal(await read("$('roiPopover').hidden && $('exportRoi').hidden"),true);
    assert.equal(await read("document.querySelectorAll('#roiTools button').length"),8);
    await screenshot('explore-empty');
    const pin=await read("document.querySelector('[data-tool=point]').getBoundingClientRect().toJSON()");
    await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:pin.x+20,y:pin.y+20});
    await until(()=>read("!$('roiTooltip').hidden && $('roiTooltip').textContent==='Theo vị trí'"));
    await click('[data-tool=point]');
    await read("$('radius_m').value='1250';$('radius_m').dispatchEvent(new Event('input',{bubbles:true}));true");
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.equal(await read("$('roiPopover').hidden && document.activeElement.dataset.tool==='point'"),true);
    await click('#roiFindPlace');
    assert.equal(await read("document.activeElement.id"),'mapPlaceQuery');
    for (const [tool, id] of Object.entries({point:'lat',province:'province_id',commune:'commune_search',
        vector:'vectorFiles',reference:'mfFile',rectangle:'rect_width_m'})) {
      await click('[data-tool="'+tool+'"]');
      assert.equal(await read(`$('selection_mode').value==='${tool}' && $('${id}').checkVisibility()`),true,tool);
      if(tool==='point') assert.equal(await read("$('radius_m').value"),'1250');
    }
    await screenshot('roi-rectangle');
    await click('#rectangleDraw');
    assert.equal(await read("$('roiPopover').hidden && map.getContainer().classList.contains('rectangle-drawing')"),true);
    await read('rectangleEditor.cancel();true');

    await navigate('roi');
    await read("map.setView([12,105],13,{animate:false});true");
    const viewportCamera = await view();
    const viewportBbox = await read('map.getBounds().toBBoxString().split(",").map(Number)');
    await click('#mapUseViewport');
    assert.equal(await read("!$('mapViewportPanel').hidden && $('mapViewportSize').textContent.includes('km') && $('mapViewportSize').textContent.includes('km²')"),true);
    assert.equal(await read("$('workspaceRoiSummary').textContent.includes('km²') && $('coords').textContent.includes('km²')"),true);
    assert.match(await read("$('mapViewportConfirm').textContent"),/Thay ROI/);
    assert.equal(await read("$('selection_mode').value"),'point');
    await click('#mapViewportCancel');
    assert.equal(await read("$('mapViewportPanel').hidden && !!pointRoiPolygon()"),true);
    assert.equal(await view(),viewportCamera);
    await click('#mapUseViewport');
    await read("map.setView([12.01,105],13,{animate:false});true");
    assert.equal(await read("$('mapViewportPanel').hidden && $('selection_mode').value==='point'"),true);
    await click('#mapUseViewport');
    await read("setPosition(12.02,105,false);true");
    assert.equal(await read("$('mapViewportPanel').hidden && $('lat').value==='12.02000'"),true);
    await read("map.setView([12,105],8,{animate:false});true");
    await click('#mapUseViewport');
    assert.match(await read("$('mapRoiStatus').textContent"),/90 km/);
    assert.equal(await read("$('mapViewportPanel').hidden && $('lat').value==='12.02000'"),true);
    await read("map.setView([12,179.99],13,{animate:false});true");
    await click('#mapUseViewport');
    assert.match(await read("$('mapRoiStatus').textContent"),/đường đổi ngày/);
    await read("map.setView([12,105],13,{animate:false});true");
    await click('#mapUseViewport');
    await screenshot('explore-viewport-confirm');
    await click('#mapViewportConfirm');
    assert.equal(await view(),viewportCamera);
    assert.equal(await read("$('selection_mode').value"),'rectangle');
    assert.equal(await read("map.getContainer().classList.contains('rectangle-drawing')"),false);
    assert.equal(await read("!$('workspaceRoiSummary').hidden && !$('exportRoi').hidden && $('roiPopover').hidden"),true);
    const captured = await read('rectangleEditor.get()');
    const actualBbox = await read('RectangleROI.bbox(rectangleEditor.get())');
    actualBbox.forEach((value,index)=>assert.ok(Math.abs(value-viewportBbox[index])<1e-9));
    assert.equal(requests.some(r=>r.method==='POST'&&r.url==='/api/scene-catalog'),false);
    await screenshot('explore-roi');
    await click('.leaflet-control-layers-toggle');
    assert.match(await read("document.querySelector('.leaflet-control-layers-base').textContent"),/Đường phố \(Esri\)/);
    assert.equal(await read("document.querySelector('.leaflet-control-layers').classList.contains('leaflet-control-layers-expanded')"),true);
    // Leaflet briefly suppresses clicks on layer choices when its menu opens.
    const chooseBasemap = index => read(`new Promise(resolve => {
      setTimeout(() => {
        document.querySelector('.leaflet-control-layers-base label:nth-child(${index}) input').click();
        resolve(true);
      }, 100);
    })`);
    await chooseBasemap(2);
    assert.equal(await read("map.hasLayer(layers['Đường phố (Esri)'])"),true);
    await until(()=>read("document.querySelector('img.leaflet-tile-loaded[src*=\"/__basemap/streets/\"]') !== null"));
    assert.equal(await view(),viewportCamera);
    assert.deepEqual(await read('rectangleEditor.get()'),captured);
    assert.equal(await read("document.querySelector('.leaflet-control-attribution a[href=\"https://goto.arcgisonline.com/maps/World_Street_Map\"]') !== null"),true);
    await chooseBasemap(3);
    await until(()=>read("document.querySelector('img.leaflet-tile-loaded[src*=\"/__basemap/topo/\"]') !== null"));
    await read("map.setView([12,105],20,{animate:false});true");
    assert.equal(await read('map.getZoom()'),20);
    const highZoomCamera = await view();
    await chooseBasemap(5);
    await until(()=>read("document.querySelector('img.leaflet-tile-loaded[src*=\"/__basemap/carto/\"]') !== null"));
    assert.equal(await view(),highZoomCamera);
    await chooseBasemap(4);
    await until(()=>read("document.querySelector('img.leaflet-tile-loaded[src*=\"/__basemap/fallback/\"]') !== null"));
    assert.equal(await view(),highZoomCamera);
    assert.deepEqual(await read('rectangleEditor.get()'),captured);
    await chooseBasemap(2);
    assert.equal(await view(),highZoomCamera);
    await chooseBasemap(1);
    assert.equal(await view(),highZoomCamera);
    assert.deepEqual(await read('rectangleEditor.get()'),captured);
    await chooseSource('downloadSource','aws');
    assert.equal(await read("$('s2_source').value==='aws' && !$('s2ProcessingSelection').hidden"),true);
    await chooseSource('s2ProcessingLevel','l1c');
    await chooseSource('downloadSource','cdse');
    assert.equal(await read("!$('s2ProcessingSelection').hidden && $('s2ProcessingLevel').value==='l1c'"),true);
    await chooseSource('mfPlatform','B');
    await click('#btnSearch');
    await until(()=>read("document.body.classList.contains('has-results')"));
    const search = requests.find(r=>r.method==='POST'&&r.url==='/api/scene-catalog');
    assert.equal(search.body.selection_mode,'rectangle');
    assert.equal(search.body.source,'cdse');
    assert.equal(search.body.s2_level,'l1c');
    assert.equal(search.body.platform,'B');
    for (const key of Object.keys(captured)) assert.equal(search.body[key],captured[key]);

    // Verify CDSE and S3 CDSE thumbnails across Sentinel-2, Sentinel-1 OCN, and Sentinel-1 RAW
    await navigate('roi');
    await chooseSource('downloadSource','s3');
    await read("$('least_cloud_enabled').checked=true;$('least_cloud_enabled').dispatchEvent(new Event('change',{bubbles:true}));true");
    await click('#btnSearch');
    await until(()=>read('document.querySelector("#s1list .scene-provider-row .scene-catalog-thumbnail img")?.naturalWidth>0'));
    await until(()=>read('!$("mapPreviewModes").hidden && document.querySelector(".leaflet-scene-map-preview-pane img")?.style.opacity==="0.85"'));
    await click('#s1list .scene-provider-row .scene-catalog-thumbnail');
    await until(()=>read('document.querySelector("#s1list .scene-expanded-thumbnail img")?.naturalWidth>0'));
    assert.equal(await read('document.querySelector("#s1list .scene-expanded-thumbnail img").getAttribute("src")'),'/api/cdse/thumbnail/0a9798ab-9366-4fa3-80e7-eaae981d7dcf?size=512');
    await click('[data-preview="scene"]');
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.src.endsWith("/api/provider/map-preview/s2tok/0?extent=scene")'));
    await screenshot('cdse-thumbnails');
    await click('[data-preview="off"]');
    assert.equal(await read('document.querySelectorAll(".leaflet-scene-map-preview-pane img").length'),0);
    await click('[data-preview="roi"]');
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.style.opacity==="0.85"'));
    await click('[data-workspace-view="explore"]');
    await chooseSource('imageKind','sar');
    await chooseSource('downloadSource','s3');
    await chooseSource('radarLevel','s1raw');
    await click('#btnSearch');
    await until(()=>read('document.querySelector("#s1list .scene-provider-row .scene-catalog-thumbnail img[src=\\"/api/cdse/thumbnail/66666666-7777-8888-9999-aaaaaaaaaaaa\\"]")?.naturalWidth>0'));
    await until(()=>read('!$("mapPreviewModes").hidden && document.querySelector(".leaflet-scene-map-preview-pane img")?.src.includes("/api/provider/map-preview/rawtok/0")'));
    await click('[data-workspace-view="explore"]');
    await chooseSource('radarLevel','s1ocn');
    await click('#btnSearch');
    await until(()=>read('document.querySelector("#s1list .scene-provider-row .scene-catalog-thumbnail img[src=\\"/api/cdse/thumbnail/11111111-2222-3333-4444-555555555555\\"]")?.naturalWidth>0'));
    await until(()=>read('!$("mapPreviewModes").hidden && document.querySelector(".leaflet-scene-map-preview-pane img")?.src.includes("/api/provider/map-preview/ocntok/0")'));

    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
    await navigate('empty');
    await screenshot('explore-mobile');
    assert.equal(await read("document.documentElement.scrollWidth<=innerWidth && $('mapUseViewport').checkVisibility()"),true);
    await cdp('Emulation.setDeviceMetricsOverride',{width:375,height:812,deviceScaleFactor:1,mobile:true});
    await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
    await click('[data-tool=point]');
    assert.equal(await read("getComputedStyle($('roiPopover')).animationName==='none' && $('roiPopover').getBoundingClientRect().left>=0 && $('lat').checkVisibility()"),true);
    await click('#roiDismiss');
    await cdp('Emulation.setEmulatedMedia',{features:[]});
    await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:1,mobile:true});
    await read("map.setView([12,105],13,{animate:false});new Promise(resolve=>setTimeout(()=>resolve(true),180))");
    await click('#mapUseViewport');
    assert.equal(await read("$('mapViewportConfirm').textContent"),'Dùng vùng này');
    await click('#mapViewportConfirm');
    assert.equal(await read("!$('workspaceRoiSummary').hidden"),true);
    await click('#mapUseViewport');
    assert.equal(await read("document.documentElement.scrollWidth<=innerWidth && $('mapViewportConfirm').getBoundingClientRect().bottom < $('map').getBoundingClientRect().bottom"),true);
    await click('#mapViewportCancel');
    assert.equal(await read("$('mapViewportPanel').hidden"),true);
    await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await navigate('roi');
    for (const mode of ['rectangle', 'province', 'commune', 'vector']) {
      await read(`$('selection_mode').value='${mode}';$('selection_mode').dispatchEvent(new Event('change'));true`);
      for (const coords of [['',''], ['105','12']]) {
        await read(`map.setView([20,107],9,{animate:false});$('lon').value='${coords[0]}';$('lat').value='${coords[1]}';true`);
        const before=await view();
        await read("$('selection_mode').value='point';$('selection_mode').dispatchEvent(new Event('change'));new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))");
        assert.equal(await view(),before);
        assert.equal(await read('Boolean(pointRoiPolygon())'),Boolean(coords[0]));
        await read(`$('selection_mode').value='${mode}';$('selection_mode').dispatchEvent(new Event('change'));true`);
      }
    }
    await read("$('selection_mode').value='point';$('lon').value='0';$('lat').value='0';true");
    assert.equal(await read('Boolean(pointRoiPolygon())'),true);
    await navigate('roi');await click('#exportRoi');
    await until(()=>fs.existsSync(path.join(downloadDir,'roi_point.geojson')));
    const roi=JSON.parse(fs.readFileSync(path.join(downloadDir,'roi_point.geojson'),'utf8'));assert.equal(roi.type,'FeatureCollection');assert.equal(roi.features[0].geometry.coordinates[0].length,5);assert.ok(roi.features[0].geometry.coordinates[0].every(([x,y])=>x>104&&x<106&&y>11&&y<13));
    await click('#roiFindPlace');
    await click('#mapPlaceQuery');
    await cdp('Input.insertText',{text:'ha noi'});
    await click('#mapPlaceForm button');
    await until(()=>read("document.querySelector('#mapPlaceResults button')?.textContent==='Hà Nội'"));
    await click('#mapPlaceResults button');
    assert.equal(await read("$('province_id').value"),'hn');
    await until(()=>read("$('workspaceRoiSummary').textContent.includes('Hà Nội') && $('workspaceRoiSummary').textContent.includes('km²')"));
    await read("$('selection_mode').value='commune';$('selection_mode').dispatchEvent(new Event('change'));true");
    await until(()=>read("$('commune_id').options.length > 1"));
    await read("$('commune_id').value='c1';$('commune_id').dispatchEvent(new Event('change'));true");
    await until(()=>read("$('communeInfo').textContent.includes('km²') && $('workspaceRoiSummary').textContent.includes('km²')"));
    await read("$('mapPlaceQuery').value='21.03, 105.85';$('mapPlaceForm').requestSubmit();true");
    await until(()=>read("$('lon').value==='105.85000' && $('roiPopover').hidden"));
    await click('[data-tool="rectangle"]');
    assert.equal(await read("$('selection_mode').value"),'rectangle');
    assert.equal(await read("map.getContainer().classList.contains('rectangle-drawing')"),true);
    const frame=await read("$('map').getBoundingClientRect().toJSON()");
    const x=frame.x+frame.width/2, y=frame.y+frame.height/2;
    await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x,y});
    await cdp('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,x,y});
    assert.equal(await read('rectangleEditor.gesture?.handle'),'draw');
    assert.equal(await read("$('roiPopover').hidden"),true);
    await cdp('Input.dispatchMouseEvent',{type:'mouseMoved',buttons:1,x:x+50,y:y+40});
    await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,x:x+50,y:y+40});
    await until(()=>read("$('roiPopover').hidden && $('rectangleStats').textContent.includes('km²')"));
    await navigate('catalog');
    const visibleFootprints = '[...document.querySelectorAll(".leaflet-scene-footprints-pane path")].filter(p=>p.checkVisibility() && Number(getComputedStyle(p).strokeOpacity)>0).length';
    assert.equal(await read("$('mapFootprintMode').value"),'selected');
    assert.equal(await read(visibleFootprints),0);
    await click('#sceneCatalogRows > :first-child .scene-catalog-select');
    await until(()=>read('document.querySelector("#sceneCatalogRows > :first-child .scene-expanded-thumbnail img")?.naturalWidth>0'));
    assert.equal(await read("$('sceneCatalogNotice').checkVisibility()"),false);
    await click('#sceneCatalogSort + .workspace-help > summary');
    assert.equal(await read("$('sceneCatalogNotice').checkVisibility()"),true);
    await click('#sceneCatalogSort + .workspace-help > summary');
    assert.equal(await read('document.querySelectorAll("#sceneCatalogRows > .scene-catalog-row").length'),50);
    assert.equal(await read('document.querySelector("#sceneCatalogRows > :first-child .scene-inline-details a").getAttribute("href")'),'/api/scene-catalog/catalog-1/download/0');
    assert.equal(await read('(()=>{const p=document.querySelector("#sceneCatalogRows > :first-child .scene-inline-details");return p.querySelector("img").getBoundingClientRect().width>200&&p.querySelector("a").getBoundingClientRect().top>=p.querySelector("img").getBoundingClientRect().bottom;})()'),true);
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.style.opacity==="0.85"'));
    const roiOpacity = 'getComputedStyle(roiLayer.getElement()).fillOpacity';
    assert.equal(await read(roiOpacity),'0');
    const footprintVisible = 'document.querySelector(".leaflet-scene-footprints-pane path").checkVisibility()';
    assert.equal(await read(footprintVisible),true);
    const setFootprintMode = mode => read(`$('mapFootprintMode').value='${mode}'; $('mapFootprintMode').dispatchEvent(new Event('change')); true`);
    assert.equal(await read(visibleFootprints),1);
    await setFootprintMode('off');
    assert.equal(await read(footprintVisible),false);
    assert.equal(await read('!!document.querySelector(".leaflet-scene-map-preview-pane .preview-loaded")'),true);
    assert.equal(await read('roiLayer.getElement().checkVisibility()'),true);
    await click('[data-preview="scene"]');
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.src.endsWith("/map-preview/0?extent=scene")'));
    await until(()=>read(roiOpacity+'==="0"'));
    assert.equal(await read(footprintVisible),false);
    await setFootprintMode('all');
    assert.equal(await read(footprintVisible),true);
    assert.equal(await read(visibleFootprints),50);
    await click('[data-preview="off"]');
    assert.equal(await read(roiOpacity),'0.08');
    assert.equal(await read('document.querySelectorAll(".leaflet-scene-map-preview-pane img").length'),0);
    await click('[data-preview="roi"]');
    await screenshot('catalog-desktop');
    await read("loadProvinces().then(()=>true)");
    await until(()=>read('!!provinceLayer'));
    await read("$('selection_mode').value='province'; selectProvince('hn',false); true");
    const provinceOpacity = 'getComputedStyle(provinceLayer.getLayers()[0].getElement()).fillOpacity';
    assert.equal(await read(provinceOpacity),'0');
    await click('[data-preview="off"]');
    assert.equal(await read(provinceOpacity),'0.22');
    await read("provinceLayer.remove(); $('selection_mode').value='point'; selectProvince(null,false); true");
    await click('[data-preview="roi"]');
    await setFootprintMode('selected');
    assert.equal(await read(visibleFootprints),1);
    await read("document.querySelector('#sceneCatalogRows > :nth-child(2)').dispatchEvent(new Event('pointerenter'));true");
    assert.equal(await read(visibleFootprints),1);
    await click('#sceneCatalogRows > :nth-child(2) .scene-catalog-select');
    await click('#sceneCatalogRows > :nth-child(3) .scene-catalog-select');
    assert.equal(await read(visibleFootprints),1);
    assert.equal(await read("sceneFootprints.selected.button===document.querySelector('#sceneCatalogRows > :nth-child(3) .scene-catalog-select')"),true);
    await setFootprintMode('all');
    assert.equal(await read(visibleFootprints),50);
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.style.opacity==="0.85"'));
    await new Promise(resolve=>setTimeout(resolve,600));
    assert.equal(await read('document.querySelector(".leaflet-scene-map-preview-pane img").getAttribute("src")'),'/api/scene-catalog/catalog-1/map-preview/2');
    await click('#sceneCatalogRows > :nth-child(25) .scene-catalog-select');
    assert.equal(await read('document.querySelector("#sceneCatalogRows > :nth-child(25) .scene-inline-details a").getAttribute("href")'),'/api/scene-catalog/catalog-1/download/24');
    assert.equal(await read('document.querySelector("#sceneCatalogRows > :first-child .scene-inline-details").hidden'),true);
    await until(()=>read("!$('mapPreviewStatus').hidden && $('mapPreviewStatus').textContent.includes('th\u1eed l\u1ea1i')"));
    await read("$('sceneCatalogSort').value='cloud';$('sceneCatalogSort').dispatchEvent(new Event('change'));true");
    await until(()=>read("sceneCatalog?.sort==='cloud'"));
    await click('#sceneCatalogRows > :first-child .scene-catalog-select');
    assert.equal(await read('document.querySelector("#sceneCatalogRows > :first-child .scene-inline-details a").getAttribute("href")'),'/api/scene-catalog/catalog-1/download/49');
    await cdp('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await screenshot('catalog-mobile');
    assert.equal(await read('document.documentElement.scrollWidth<=innerWidth'),true);
    await cdp('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
    await navigate('sar');await click('.s1-orbit-choice:nth-child(3) > button');
    assert.equal(await read('document.getElementById("dl").getAttribute("href")'),'/api/s1gee/download?scene_ids=SAR-1');
    assert.equal(await read('document.getElementById("preview").parentElement.parentElement.className'),'s1-orbit-choice');
    assert.equal(await read('getComputedStyle(document.querySelector("#result .meta")).color'),await read('getComputedStyle(document.querySelector("#result")).color'));
    await read("$('mapPreviewBand').value='VH';$('mapPreviewBand').dispatchEvent(new Event('change'));true");
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.src.endsWith("/api/s1gee/map-preview/test/1?band=VH")'));
    await until(()=>read('document.querySelector(".leaflet-scene-map-preview-pane img")?.style.opacity==="0.85"'));
    await screenshot('sar-inline');
    await navigate('matched');await click('[data-tool="reference"]');
    const reference=path.join(output,'fixture-reference.tif');fs.writeFileSync(reference,'Fixture upload; API response mocked.');
    await cdp('DOM.setFileInputFiles',{nodeId:await node('#mfFile'),files:[reference]});await until(()=>read('!document.getElementById("mfCopyRoi").disabled'));
    assert.equal(await read("$('mfReferenceMeta').textContent.includes('km²') && $('workspaceRoiSummary').textContent.includes('km²')"),true);
    await click('#btnSearch');await until(()=>read('document.querySelectorAll("#mfSceneRows > article").length===50'));
    await click('#mfScene0');await until(()=>read('document.querySelector("#mfPreview0 img")?.naturalWidth>0'));
    assert.equal(await read('document.getElementById("mfPreflight").closest(".mf-scene").querySelector("input").id'),'mfScene0');
    await click('#mfPreflight');await until(()=>read('!document.getElementById("mfConfirmation").hidden'));
    assert.equal(await read('document.getElementById("mfConfirm").closest(".mf-scene").querySelector("input").id'),'mfScene0');
    assert.equal(await read('document.getElementById("mfConfirm").disabled'),true);
    await screenshot('matched-inline');
    await click('#mfScene1');assert.equal(await read('document.getElementById("mfPreflight").closest(".mf-scene").querySelector("input").id'),'mfScene1');
    await click('#mfScene24');assert.equal(await read('document.getElementById("mfPreflight").closest(".mf-scene").querySelector("input").id'),'mfScene24');
    assert.equal(requests.some(r=>r.method==='POST'&&r.url===`${API}/jobs`),false);
    await click('#workspaceClose');
    await read("map.setView([12,105],13,{animate:false});true");
    await click('#mapUseViewport');
    await click('#mapViewportConfirm');
    assert.equal(await read("$('selection_mode').value==='rectangle' && SelectionState.getSource()==='manual' && SelectionState.getReferenceDraft().reference_id==='reference-1' && !MatchedFrame.isActive()"),true);
    await navigate('empty');
    await click('[data-workspace-view="tasking"]');
    assert.equal(await read("!$('roiDock').hidden && document.body.classList.contains('is-exploring') && $('roiPopover').hidden && $('exportRoi').hidden"),true);
    assert.equal(await read("document.querySelectorAll('#roiTools button').length"),8);
    await click('#roiFindPlace');
    assert.equal(await read("!$('workspaceTasking').hidden && !$('roiPopover').hidden && document.activeElement.id==='mapPlaceQuery'"),true);
    await click('[data-tool="rectangle"]');
    assert.equal(await read("!$('workspaceTasking').hidden && $('selection_mode').value==='rectangle' && map.getContainer().classList.contains('rectangle-drawing')"),true);
    await click('#rectangleDraw');
    assert.equal(await read("!$('workspaceTasking').hidden && $('roiPopover').hidden && map.getContainer().classList.contains('rectangle-drawing')"),true);
    await read('rectangleEditor.cancel();true');
    await navigate('roi');
    await click('[data-workspace-view="tasking"]');
    assert.equal(await read("!$('workspaceTasking').hidden && $('sidebar').hidden"),true);
    assert.equal(await read("!$('roiDock').hidden && !$('workspaceRoiSummary').hidden && !$('exportRoi').hidden && $('roiPopover').hidden"),true);
    assert.equal(await read("document.getElementById('taskingRoiSummary') === null"),true);
    assert.equal(await read("$('taskingSensorOptical').checked && !$('taskingSatellitePicker').open"),true);
    const providerValues = () => read("[...document.querySelectorAll('input[name=taskingProvider]')].map(input=>input.value)");
    const satelliteOptions = () => read("[...$('taskingSatellitePicker').querySelectorAll('input[name=satellite]')].map(input=>input.value)");
    assert.deepEqual(await providerValues(),['esa_optical','usgs','planet']);
    await click('#taskingAdvanced > summary');
    await click('#taskingSatellitePicker > summary');
    assert.deepEqual(await satelliteOptions(),['s2a','s2b','s2c']);
    await click('#taskingSatellitePicker input[value="s2a"]');
    await click('#taskingProviderOptions label:has(input[value="planet"])');
    await until(()=>read("document.querySelectorAll('#taskingSatelliteList input[name=satellite]').length===2"));
    await read("$('taskingResolutionPreset').value='hr';$('taskingResolutionPreset').dispatchEvent(new Event('change',{bubbles:true}));true");
    assert.deepEqual(await providerValues(),['planet']);
    await until(()=>read("document.querySelector('#taskingProviderOptions [data-provider-id=\"planet\"] .tasking-offer-unit')?.textContent==='$2.50/km²'"));
    await read("$('taskingResolutionPreset').value='all';$('taskingResolutionPreset').dispatchEvent(new Event('change',{bubbles:true}));true");
    await click('#taskingSatellitePicker > summary');
    assert.deepEqual(await satelliteOptions(),['planet:50004','planet:50005']);
    await click('#taskingProviderOptions label:has(input[value="esa_optical"])');
    assert.equal(await read("$('taskingPolarizationField').hidden && $('taskingLookDirectionField').hidden"),true);
    await click('#taskingSensorSar');
    assert.equal(await read("!$('taskingSatellitePicker').open && !$('taskingPolarizationField').hidden && !$('taskingLookDirectionField').hidden"),true);
    assert.deepEqual(await providerValues(),['esa_sar','iceye','umbra','synspective']);
    const polValues = () => read("[...$('taskingPolarizationOptions').querySelectorAll('button')].map(b=>b.dataset.polarization)");
    const lookValues = () => read("[...$('taskingLookDirectionOptions').querySelectorAll('button')].map(b=>b.dataset.lookDirection)");
    assert.deepEqual(await polValues(),['VV+VH','HH+HV','VV','HH']);
    assert.deepEqual(await lookValues(),['right']);
    await click('#taskingProviderOptions label:has(input[value="iceye"])');
    assert.deepEqual(await polValues(),['VV','HH']);
    assert.deepEqual(await lookValues(),['any','right','left']);
    await click('#taskingPolarizationOptions button[data-polarization="HH"]');
    await click('#taskingLookDirectionOptions button[data-look-direction="left"]');
    await until(()=>read("document.querySelectorAll('#taskingSatelliteList input[name=satellite]').length===2"));
    await until(()=>read("document.querySelector('#taskingProviderOptions [data-provider-id=\"iceye\"] .tasking-offer-unit')?.textContent==='$28.50/km²'"));
    await click('#taskingProviderOptions .tasking-mode-pill[data-provider-id="iceye"][data-mode-id="spot_fine_25cm"]');
    await until(()=>read("document.querySelector('#taskingProviderOptions [data-provider-id=\"iceye\"] .tasking-offer-unit')?.textContent==='$42.00/km²'"));
    assert.equal(await read("document.querySelector('#taskingProviderOptions [data-provider-id=\"iceye\"] .tasking-offer-tier').textContent"),'$1050.00');
    assert.match(await read("$('taskingPricingSummary').textContent"),/SKYFI/);
    assert.equal(await read("Boolean($('taskingStartTime').value) && Boolean($('taskingEndTime').value) && $('taskingWindowSummary').textContent.includes('Cửa sổ thời gian')"),true);
    assert.equal(await read("!$('taskingSearch').hidden && !$('taskingPlan').hidden"),true);
    await screenshot('tasking-skyfi-sidebar');
    // Direct Add-to-Cart straight from form (auto-tasking without searching passes first)
    await click('#taskingPlan');
    await until(()=>read("!$('taskingModalBackdrop').hidden && !$('taskingReview').hidden && $('taskingCartBadge').textContent==='1'"));
    assert.equal(await read("$('taskingReviewBadge').textContent"),'Hãng tự chọn lượt chụp');
    assert.match(await read("$('taskingReviewRateMeta').textContent"),/\$42\.00\/km²/);
    assert.match(await read("$('taskingSpecResolution').textContent"),/25 cm class/);
    assert.match(await read("$('taskingSpecSixthValue').textContent"),/Spot Fine · 25 cm · HH · Nhìn trái/);
    await screenshot('tasking-skyfi-modal');
    await click('#taskingGoToCart');
    assert.equal(await read("!$('taskingCartModal').hidden && document.querySelectorAll('#taskingCartItems .tasking-cart-item').length===1"),true);
    assert.equal(await read("$('taskingCartTotal').textContent"),'$1050.00');
    await screenshot('tasking-skyfi-cart');
    await click('#taskingCheckoutSubmit');
    await until(()=>read("!$('taskingReceipt').hidden && $('taskingCartBadge').hidden"));
    await click('#taskingReceiptClose');
    // Optional pass lookup flow still works as well
    await click('#taskingSearch');
    await until(()=>read("!$('taskingResults').hidden"));
    const iceyeOppReq=requests.findLast(r=>r.method==='POST'&&r.url==='/api/tasking/opportunities');
    assert.deepEqual(iceyeOppReq.body.satellites,['iceye:55002','iceye:55010']);
    assert.ok(typeof iceyeOppReq.body.start_at==='string' && typeof iceyeOppReq.body.end_at==='string');
    assert.match(await read("$('taskingResultsTitle').textContent"),/SAR · ICEYE/);
    await click('#taskingFilters');
    await click('#taskingProviderOptions label:has(input[value="esa_sar"])');
    await click('#taskingSatellitePicker > summary');
    assert.deepEqual(await satelliteOptions(),['s1c','s1d']);
    await click('#taskingSatellitePicker input[value="s1d"]');
    await cdp('Input.dispatchKeyEvent',{type:'keyDown',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    await cdp('Input.dispatchKeyEvent',{type:'keyUp',key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    assert.equal(await read("!$('taskingSatellitePicker').open && document.activeElement===document.querySelector('#taskingSatellitePicker > summary')"),true);
    await click('#taskingSearch');
    await until(()=>read("!$('taskingResults').hidden"));
    assert.deepEqual(requests.findLast(r=>r.method==='POST'&&r.url==='/api/tasking/opportunities').body.satellites,['s1c','s1d']);
    assert.match(await read("$('taskingResultsTitle').textContent"),/SAR · ESA/);
    await click('#taskingFilters');
    await click('#taskingSensorOptical');
    assert.equal(await read("$('taskingResults').hidden && $('taskingFilters').hidden"),true);
    await click('#taskingSearch');
    await until(()=>read("!$('taskingResults').hidden && $('taskingOpportunities').querySelectorAll('button').length===2"));
    const taskingQuery=requests.findLast(r=>r.method==='POST'&&r.url==='/api/tasking/opportunities');
    assert.equal(taskingQuery.body.roi.type,'Polygon');
    assert.deepEqual(taskingQuery.body.satellites,['s2a','s2b','s2c']);
    assert.equal(await read("$('taskingForm').hidden && !$('taskingTimeZone')"),true);
    await click('#taskingOpportunities button:first-child');
    assert.equal(await read("!!document.querySelector('.tasking-track') && !!document.querySelector('.tasking-footprint')"),true);
    await click('#taskingFilters');
    assert.equal(await read("!$('taskingForm').hidden && $('taskingResults').hidden"),true);
    await click('#taskingFilters');
    assert.equal(await read("$('taskingForm').hidden && $('taskingOpportunities').firstElementChild.getAttribute('aria-pressed')==='true'"),true);
    await screenshot('tasking-planned');
    await click('#taskingOpportunities button:nth-child(2)');
    assert.equal(await read("!!document.querySelector('.tasking-track') && !document.querySelector('.tasking-footprint')"),true);
    await click('#taskingPlan');
    await click('#taskingSave');
    await until(()=>fs.existsSync(path.join(downloadDir,'ke-hoach-tasking-s2c.json')));
    const simulation=JSON.parse(fs.readFileSync(path.join(downloadDir,'ke-hoach-tasking-s2c.json'),'utf8'));
    assert.equal(simulation.simulation,true);
    assert.equal(simulation.opportunity.kind,'predicted');
    assert.deepEqual(simulation.roi,taskingQuery.body.roi);
    await cdp('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:1,mobile:true});
    await screenshot('tasking-mobile');
    assert.equal(await read("document.documentElement.scrollWidth <= innerWidth && $('taskingPlan').checkVisibility()"),true);
    await click('#taskingFilters');
    const taskingMobileCamera=await view();
    await read("$('taskingAdvanced').open = true; true");
    await click('#taskingSatellitePicker > summary');
    const satelliteMenuLayout=await read(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const picker=$('taskingSatellitePicker');
      const menu=picker.querySelector('.tasking-satellite-menu').getBoundingClientRect();
      const pane=picker.closest('.workspace-scroll').getBoundingClientRect();
      resolve({open:picker.open,menuTop:menu.top,menuBottom:menu.bottom,paneTop:pane.top,paneBottom:pane.bottom});
    })))`);
    assert.equal(await view(),taskingMobileCamera);
    await screenshot('tasking-optical-menu-320');
    const {open,menuTop,menuBottom,paneTop,paneBottom}=satelliteMenuLayout;
    assert.ok(open && menuTop>=paneTop && menuBottom<=paneBottom+1, JSON.stringify(satelliteMenuLayout));
    await click('[data-workspace-view="explore"]');
    assert.equal(await read("!document.querySelector('.tasking-track')?.checkVisibility()"),true);
    assert.deepEqual(errors,[]);
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({scope:'Full workspace in isolated Chrome; fixture APIs, no live providers',checks:{taskingSimulationAndTrack:true,emptyRoiAndManualEditor:true,viewportRoiCaptureAndExplicitSearch:true,staleViewportAndInvalidBounds:true,basemapSwitchPreservesCameraAndRoi:true,referenceDraftPreserved:true,roiGeoJsonDownload:true,catalogueInlinePreviewAndDownloads:true,longLists50Rows:true,mobileNoHorizontalOverflow:true,sarSelectionMovesPreviewAndDownload:true,frameSelectionMovesControls:true,preflightConfirmationStaysInline:true,acknowledgementRequired:true,noUnconfirmedJob:true},errors},null,2));
    console.log('PASS: Chrome Optical/SAR filters, Tasking search, tracks, footprints and simulation files, basemaps, ROI, results, downloads, preflight, and desktop/mobile layout. Fixture APIs.');
  } finally {socket?.close();browser.kill();server.close();}
})().catch(error=>{console.error(error);server.close();process.exitCode=1;});
