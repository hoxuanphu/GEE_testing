"""Sentinel-1 Level-0 search and full-scene ZIP contracts."""
import io
import unittest
from unittest.mock import Mock, patch
from zipfile import ZipFile

from shapely.geometry import box, mapping

from app import cdse, main
from app.admin_boundaries import Province
from app.geo import Bbox
from tests.local_client import local_client


PRODUCT_ID = "aaa3c6c9-62e0-4a02-8bf8-c9684c2ee540"
NAME = "S1D_IW_RAW__0SDV_20261123T110533_20261123T110605_005594_00AB84_F88F.SAFE"
PREFIX = f"Sentinel-1/SAR/IW_RAW__0S/2026/11/23/{NAME}"
DATES = {"start_date": "2026-11-23", "end_date": "2026-11-24"}
FOOTPRINT = mapping(box(105.7, 20.8, 106.0, 21.1))


def catalogue_row(pid=PRODUCT_ID, footprint=FOOTPRINT):
    return {
        "Id": pid,
        "Name": NAME,
        "ContentDate": {"Start": "2026-11-23T11:05:33.599571Z"},
        "ContentLength": 1_797_796_552,
        "Online": True,
        "S3Path": f"/eodata/{PREFIX}",
        "GeoFootprint": footprint,
        "Attributes": [{"Name": "orbitDirection", "Value": "DESCENDING"}],
    }


class TestS1Raw(unittest.TestCase):
    def test_point_search_filters_raw_and_returns_scene_identity(self):
        response = Mock()
        response.json.return_value = {"value": [catalogue_row()]}
        with patch.object(cdse.requests, "get", return_value=response) as get, local_client(main.app) as client:
            result = client.get("/api/s1/raw/scenes", params={"lon": 105.834, "lat": 21.028, **DATES})
        self.assertEqual(result.status_code, 200, result.text)
        query = get.call_args.kwargs["params"]["$filter"]
        self.assertIn("Value eq 'IW_RAW__0S'", query)
        self.assertIn("POINT(105.834 21.028)", query)
        product, = result.json()["products"]
        self.assertEqual((product["id"], product["name"], product["orbit_direction"]),
                         (PRODUCT_ID, NAME, "DESCENDING"))
        self.assertEqual(product["footprint"]["type"], "Polygon")

    def test_province_search_keeps_scenes_intersecting_the_province(self):
        geometry = mapping(box(105.8, 21.0, 105.9, 21.08))
        province = Province("VN01", "Hà Nội", geometry, Bbox(west=105.5, south=20.6, east=106.1, north=21.3))
        outside = catalogue_row("outside", mapping(box(105.5, 20.6, 105.6, 20.7)))
        response = Mock()
        response.json.return_value = {"value": [catalogue_row(), outside]}
        with patch.object(main, "get_province", return_value=province), \
             patch.object(cdse.requests, "get", return_value=response) as get, local_client(main.app) as client:
            result = client.get("/api/province/scenes", params={"province_id": "VN01", "dataset": "s1raw", **DATES})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertIn("Value eq 'IW_RAW__0S'", get.call_args.kwargs["params"]["$filter"])
        self.assertEqual(result.json()["total_scenes"], 1)
        self.assertEqual(result.json()["groups"][0]["scenes"][0]["id"], PRODUCT_ID)

    def test_raw_download_preserves_safe_tree_and_measurement_bytes(self):
        contents = {"manifest.safe": b"<manifest/>", "s1d-iw-raw-s-vv.dat": b"\x00\x01\x02"}
        files = [{"key": f"{PREFIX}/{rel}", "size": len(data), "rel": rel} for rel, data in contents.items()]

        def read_object(key, creds, size):
            return iter((contents[key.removeprefix(PREFIX + "/")],))

        with patch.object(main, "get_s3_credentials", return_value=("fixture-key", "fixture-secret")), \
             patch.object(main, "get_product_s3_path", return_value=f"/eodata/{PREFIX}"), \
             patch.object(main, "s3_list_product_files", return_value=files), \
             patch.object(main, "iter_s3_object", side_effect=read_object), local_client(main.app) as client:
            result = client.get("/api/s1/s3/download", params={"product_id": PRODUCT_ID, "filename": NAME + ".zip"})
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.headers["Content-Disposition"], f'attachment; filename="{NAME}.zip"')
        with ZipFile(io.BytesIO(result.content)) as archive:
            self.assertEqual({name: archive.read(name) for name in archive.namelist()},
                             {f"{NAME}/{rel}": data for rel, data in contents.items()})
