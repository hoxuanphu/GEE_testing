"""Tasking predictions and official acquisition geometry use separate evidence."""

import datetime as dt
import unittest
from unittest.mock import patch

from sgp4.api import Satrec
from shapely.geometry import box

from app import tasking, tasking_pricing, tasking_sources


TLE = (
    "1 25544U 98067A   24115.51407066  .00016717  00000+0  30182-3 0  9990",
    "2 25544  51.6393 160.4574 0003567  93.8066  35.9199 15.50164684450000",
)
DAY = dt.datetime(2024, 4, 24, 12, tzinfo=dt.UTC)


class TaskingTests(unittest.TestCase):
    def test_track_splits_the_antimeridian_with_shared_boundary(self):
        self.assertEqual(tasking.track_geometry([(179, 20), (-179, 22)])["coordinates"], [
            [[179.0, 20.0], [180.0, 21.0]],
            [[-180.0, 21.0], [-179.0, 22.0]],
        ])

    def test_ground_track_propagates_to_finite_changing_wgs84_positions(self):
        satellite = Satrec.twoline2rv(*TLE)
        points = tasking.ground_positions(satellite, DAY, [0, 60, 120])
        self.assertEqual(points.shape, (3, 2))
        self.assertTrue((abs(points[:, 0]) <= 180).all())
        self.assertTrue((abs(points[:, 1]) <= 52).all())
        self.assertGreater(abs(points[-1, 1] - points[0, 1]), 1)

    def test_s1_ring_and_s2_polygon_are_read_as_a_planned_footprint(self):
        for geometry in (
            "<LinearRing>{coords}</LinearRing>",
            "<Polygon><outerBoundaryIs><LinearRing>{coords}</LinearRing></outerBoundaryIs></Polygon>",
        ):
            with self.subTest(geometry=geometry):
                body = geometry.format(coords="<coordinates>179,10,0 -179,10,0 -179,12,0 179,12,0 179,10,0</coordinates>")
                xml = f"""<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark>
                  <TimeSpan><begin>2024-04-24T12:00:00</begin><end>2024-04-24T12:02:00</end></TimeSpan>
                  {body}</Placemark></Document></kml>""".encode()
                planned, = tasking_sources.parse_acquisitions(xml)
                self.assertEqual(planned.start, DAY)
                self.assertTrue(planned.footprint.intersects(box(179.5, 10.5, 179.7, 11.5)))
                self.assertTrue(planned.footprint.intersects(box(-179.7, 10.5, -179.5, 11.5)))
                self.assertFalse(planned.footprint.intersects(box(0, 10.5, 1, 11.5)))

    def test_only_intersecting_plans_receive_footprints_landsat_stays_estimated(self):
        sat = Satrec.twoline2rv(*TLE)
        lon, lat = tasking.ground_positions(sat, DAY, [1200])[0]
        roi = box(lon - 0.2, lat - 0.2, lon + 0.2, lat + 0.2)
        pass_time = DAY + dt.timedelta(minutes=20)
        entry = tasking_sources.Acquisition(pass_time, pass_time + dt.timedelta(minutes=2), roi, "IW")
        unrelated = tasking_sources.Acquisition(pass_time, pass_time + dt.timedelta(minutes=2), box(0, -89, 1, -88), "IW")
        calibration = tasking_sources.Acquisition(pass_time, pass_time + dt.timedelta(minutes=2), roi, "VIC")
        plan = tasking_sources.AcquisitionPlan(DAY, DAY + dt.timedelta(days=1), (entry, unrelated))
        optical_plan = tasking_sources.AcquisitionPlan(DAY, DAY + dt.timedelta(days=1), (calibration,))
        with patch.object(tasking, "load_inputs", return_value=(
            {"s1c": sat, "s2b": sat, "l8": sat}, {"s1c": plan, "s2b": optical_plan}, [],
        )):
            result = tasking.search(roi, ["s1c", "s2b", "l8"], DAY, DAY + dt.timedelta(hours=2))
        self.assertEqual({r["satellite_id"] for r in result["satellites"]}, {"s1c", "s2b", "l8"})
        planned = [row for row in result["opportunities"] if row["kind"] == "planned"]
        self.assertEqual(len(planned), 1)
        self.assertEqual(planned[0]["satellite_id"], "s1c")
        self.assertEqual(planned[0]["footprint"]["type"], "Polygon")
        estimated = [row for row in result["opportunities"] if row["satellite_id"] == "l8"]
        self.assertTrue(estimated)
        self.assertTrue(all(row["footprint"] is None and row["kind"] == "predicted" for row in estimated))
        self.assertTrue(all(row["track"]["coordinates"] for row in result["satellites"]))

    def test_validator_rejects_past_or_excessive_windows(self):
        today = DAY.date()
        with self.assertRaisesRegex(ValueError, "14"):
            tasking.date_window(today, today + dt.timedelta(days=14), DAY)
        with self.assertRaises(ValueError):
            tasking.date_window(today - dt.timedelta(days=1), today, DAY)

        # Exact hour/minute start_at and end_at window support
        start_at = DAY + dt.timedelta(hours=2, minutes=30)
        end_at = DAY + dt.timedelta(hours=8, minutes=45)
        w_start, w_end = tasking.date_window(today, today, DAY, start_at=start_at, end_at=end_at)
        self.assertEqual(w_start, start_at)
        self.assertEqual(w_end, end_at)

        # Timezone-aware offset (+07:00) converts cleanly to UTC
        vn_tz = dt.timezone(dt.timedelta(hours=7))
        vn_start = (DAY + dt.timedelta(hours=1)).astimezone(vn_tz)
        vn_end = (DAY + dt.timedelta(hours=5)).astimezone(vn_tz)
        w_start2, w_end2 = tasking.date_window(today, today, DAY, start_at=vn_start, end_at=vn_end)
        self.assertEqual(w_start2, DAY + dt.timedelta(hours=1))
        self.assertEqual(w_end2, DAY + dt.timedelta(hours=5))

        with self.assertRaises(ValueError):
            tasking.date_window(today, today, DAY, start_at=end_at, end_at=start_at)
        with self.assertRaisesRegex(ValueError, "14"):
            tasking.date_window(today, today + dt.timedelta(days=15), DAY,
                                start_at=start_at, end_at=DAY + dt.timedelta(days=14, minutes=1))

    def test_commercial_constellation_filtering_sorting_and_orbit_search(self):
        import json

        fresh_epoch = DAY.isoformat()
        stale_epoch = (DAY - dt.timedelta(days=10)).isoformat()
        planet_payload = json.dumps([
            {"NORAD_CAT_ID": 50003, "OBJECT_NAME": "FLOCK 4Y-12", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 50002, "OBJECT_NAME": "FLOCK 4Y-2", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 50001, "OBJECT_NAME": "SKYSAT-C10", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 50004, "OBJECT_NAME": "SKYSAT-C2", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 50005, "OBJECT_NAME": "PELICAN-2", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 50006, "OBJECT_NAME": "SKYSAT-C1 DEB", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 50007, "OBJECT_NAME": "FLOCK 3P-1", "EPOCH": stale_epoch},
        ]).encode()
        with patch.object(tasking_sources, "download", return_value=planet_payload):
            items = tasking_sources.list_provider_satellites("planet", now=DAY)
        self.assertEqual([item["name"] for item in items], [
            "SKYSAT-C2", "SKYSAT-C10", "PELICAN-2", "FLOCK 4Y-2", "FLOCK 4Y-12",
        ])
        self.assertEqual(items[0]["id"], "planet:50004")

        iceye_payload = json.dumps([
            {"NORAD_CAT_ID": 55010, "OBJECT_NAME": "ICEYE-X10", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 55002, "OBJECT_NAME": "ICEYE-X2", "EPOCH": fresh_epoch},
            {"NORAD_CAT_ID": 55099, "OBJECT_NAME": "OTHER SAT", "EPOCH": fresh_epoch},
        ]).encode()
        with patch.object(tasking_sources, "download", return_value=iceye_payload):
            iceye_items = tasking_sources.list_provider_satellites("iceye", now=DAY)
            sat_meta = tasking_sources.resolve_satellite("iceye:55002")
        self.assertEqual([i["id"] for i in iceye_items], ["iceye:55002", "iceye:55010"])
        self.assertEqual(sat_meta.name, "ICEYE-X2")
        self.assertEqual(sat_meta.proximity_km, 400)

        sat = Satrec.twoline2rv(*TLE)
        lon, lat = tasking.ground_positions(sat, DAY, [1200])[0]
        roi = box(lon - 0.2, lat - 0.2, lon + 0.2, lat + 0.2)
        with patch.object(tasking_sources, "download", return_value=iceye_payload), \
             patch.object(tasking, "load_inputs", return_value=({"iceye:55002": sat}, {}, [])):
            result = tasking.search(roi, ["iceye:55002"], DAY, DAY + dt.timedelta(hours=2))
        self.assertEqual(result["satellites"][0]["name"], "ICEYE-X2")
        self.assertTrue(result["opportunities"])
        self.assertTrue(all(r["kind"] == "predicted" and r["footprint"] is None for r in result["opportunities"]))

        req = tasking.TaskingRequest(
            roi={"type": "Polygon", "coordinates": [[[105, 12], [105.1, 12], [105.1, 12.1], [105, 12.1], [105, 12]]]},
            start_date=DAY.date(),
            end_date=DAY.date(),
            satellites=["iceye:55002", "umbra:59001", "synspective:60001", "planet:50004", "s1c"],
        )
        self.assertEqual(len(req.satellites), 5)
        with self.assertRaises(ValueError):
            tasking.TaskingRequest(
                roi={"type": "Polygon", "coordinates": [[[105, 12], [105.1, 12], [105.1, 12.1], [105, 12.1], [105, 12]]]},
                start_date=DAY.date(),
                end_date=DAY.date(),
                satellites=["unknown:123"],
            )

    def test_geodesic_area_and_reference_pricing_scale_with_roi(self):
        # 0.1° x 0.1° box near latitude 12°N is roughly 10.89 km x 11.06 km ≈ 120.4 km²
        poly = {"type": "Polygon", "coordinates": [[[105.0, 12.0], [105.1, 12.0], [105.1, 12.1], [105.0, 12.1], [105.0, 12.0]]]}
        area = tasking_pricing.geodesic_area_km2(poly)
        self.assertGreater(area, 115.0)
        self.assertLess(area, 125.0)

        with patch.object(tasking_pricing, "configured_pricing_apis", return_value=[]):
            large_optical = tasking_pricing.quote_tasking("optical", roi=poly)
            small_sar = tasking_pricing.quote_tasking("sar", area_km2=16.0)

        self.assertEqual(large_optical["quotes"]["esa_optical"]["total_usd"], 0.0)
        self.assertEqual(large_optical["quotes"]["usgs"]["pricing_source"], "open_data")
        planet = large_optical["quotes"]["planet"]
        self.assertEqual(planet["price_per_km2"], 12.0)
        self.assertAlmostEqual(planet["billable_area_km2"], area, places=1)
        self.assertAlmostEqual(planet["total_usd"], round(12.0 * area, 2), places=1)
        self.assertFalse(planet["is_live"])

        # Small 16 km² ROI is billed at 25 km² commercial minimum
        iceye = small_sar["quotes"]["iceye"]
        self.assertEqual(iceye["billable_area_km2"], 25.0)
        self.assertEqual(iceye["total_usd"], 625.0)
        umbra = small_sar["quotes"]["umbra"]
        self.assertEqual(umbra["price_per_km2"], 27.0)
        self.assertEqual(umbra["total_usd"], 675.0)

    def test_live_pricing_precedence_and_error_fallback(self):
        poly = {"type": "Polygon", "coordinates": [[[105.0, 12.0], [105.05, 12.0], [105.05, 12.05], [105.0, 12.05], [105.0, 12.0]]]}
        skyfi_rates = {
            "iceye": {"price_per_km2": 30.0, "min_area_km2": 25.0, "max_area_km2": 1000.0},
            "synspective": {"price_per_km2": 19.5, "min_area_km2": 25.0, "max_area_km2": 1000.0},
        }
        direct_iceye = {"price_per_km2": 28.0, "total_usd": 840.0}
        with patch.object(tasking_pricing, "configured_pricing_apis", return_value=["skyfi", "iceye", "umbra"]), \
             patch.object(tasking_pricing, "_fetch_skyfi_pricing", return_value=skyfi_rates), \
             patch.object(tasking_pricing, "_fetch_iceye_quote", return_value=direct_iceye), \
             patch.object(tasking_pricing, "_fetch_umbra_quote", side_effect=OSError("network down")):
            quoted = tasking_pricing.quote_tasking("sar", roi=poly)

        # Direct ICEYE API overrides SkyFi
        self.assertEqual(quoted["quotes"]["iceye"]["pricing_source"], "iceye_api")
        self.assertTrue(quoted["quotes"]["iceye"]["is_live"])
        self.assertEqual(quoted["quotes"]["iceye"]["price_per_km2"], 28.0)
        self.assertEqual(quoted["quotes"]["iceye"]["total_usd"], 840.0)
        # Synspective uses SkyFi multi-provider live quote
        self.assertEqual(quoted["quotes"]["synspective"]["pricing_source"], "skyfi_api")
        self.assertTrue(quoted["quotes"]["synspective"]["is_live"])
        self.assertEqual(quoted["quotes"]["synspective"]["price_per_km2"], 19.5)
        # Umbra direct API error gracefully falls back to reference tariff with warning
        self.assertEqual(quoted["quotes"]["umbra"]["pricing_source"], "reference")
        self.assertFalse(quoted["quotes"]["umbra"]["is_live"])
        self.assertIn("UMBRA", quoted["quotes"]["umbra"]["warning"])

    def test_pricing_endpoint_validates_roi(self):
        from fastapi import HTTPException

        with patch.object(tasking_pricing, "configured_pricing_apis", return_value=[]):
            res = tasking.pricing(tasking.TaskingPricingRequest(sensor="optical", area_km2=30.0))
        self.assertEqual(res["quotes"]["planet"]["total_usd"], 360.0)
        self.assertEqual(res["quotes"]["planet"]["mode_id"], "skysat_50cm")

        with patch.object(tasking_pricing, "configured_pricing_apis", return_value=[]):
            ps_res = tasking.pricing(tasking.TaskingPricingRequest(
                sensor="optical", area_km2=40.0, modes={"planet": "planetscope_3m"},
            ))
            sar_res = tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar", area_km2=30.0,
                modes={"iceye": "spot_fine_25cm", "umbra": "spot_25cm", "synspective": "sliding_spot_1m"},
            ))
            scan_res = tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar", area_km2=30.0, modes={"iceye": "scan_15m"},
            ))
        self.assertEqual(ps_res["quotes"]["planet"]["price_per_km2"], 2.5)
        self.assertEqual(ps_res["quotes"]["planet"]["total_usd"], 100.0)
        self.assertEqual(sar_res["quotes"]["iceye"]["price_per_km2"], 40.0)
        self.assertEqual(sar_res["quotes"]["iceye"]["total_usd"], 1200.0)
        self.assertEqual(sar_res["quotes"]["umbra"]["price_per_km2"], 45.0)
        self.assertEqual(sar_res["quotes"]["synspective"]["price_per_km2"], 24.0)
        # Scan mode has 100 km² minimum
        self.assertEqual(scan_res["quotes"]["iceye"]["billable_area_km2"], 100.0)
        self.assertEqual(scan_res["quotes"]["iceye"]["total_usd"], 800.0)

        with self.assertRaises(HTTPException) as ctx:
            tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar",
                roi={"type": "Point", "coordinates": [105.0, 12.0]},
            ))
        self.assertEqual(ctx.exception.status_code, 422)

        with self.assertRaises(HTTPException) as bad_mode:
            tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar", area_km2=25.0, modes={"iceye": "nonexistent_mode"},
            ))
        self.assertEqual(bad_mode.exception.status_code, 422)

        with patch.object(tasking_pricing, "configured_pricing_apis", return_value=[]):
            pol_res = tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar", area_km2=25.0,
                polarizations={"esa_sar": "HH+HV", "iceye": "HH", "umbra": "VV"},
                look_directions={"esa_sar": "right", "iceye": "left", "umbra": "right"},
            ))
        self.assertEqual(pol_res["quotes"]["esa_sar"]["polarization"], "HH+HV")
        self.assertEqual(pol_res["quotes"]["esa_sar"]["look_direction"], "right")
        self.assertEqual(pol_res["quotes"]["iceye"]["polarization"], "HH")
        self.assertEqual(pol_res["quotes"]["iceye"]["look_direction"], "left")
        self.assertEqual(pol_res["quotes"]["umbra"]["polarization"], "VV")
        self.assertEqual(pol_res["quotes"]["umbra"]["look_direction"], "right")
        self.assertEqual(pol_res["quotes"]["synspective"]["polarization"], "VV")
        self.assertEqual(pol_res["quotes"]["synspective"]["look_direction"], "any")

        with self.assertRaises(HTTPException) as bad_look:
            tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar", area_km2=25.0, look_directions={"esa_sar": "left"},
            ))
        self.assertEqual(bad_look.exception.status_code, 422)

        with self.assertRaises(HTTPException) as bad_pol:
            tasking.pricing(tasking.TaskingPricingRequest(
                sensor="sar", area_km2=25.0, polarizations={"iceye": "VV+VH"},
            ))
        self.assertEqual(bad_pol.exception.status_code, 422)

        with self.assertRaises(HTTPException) as optical_pol:
            tasking.pricing(tasking.TaskingPricingRequest(
                sensor="optical", area_km2=25.0, polarizations={"planet": "VV"},
            ))
        self.assertEqual(optical_pol.exception.status_code, 422)
