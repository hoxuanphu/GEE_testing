"""The Marketplace and data workspace have distinct browser entry points."""
import unittest

from app.main import app
from tests.local_client import local_client


class WorkspaceRoutesTests(unittest.TestCase):
    def setUp(self):
        self.client = local_client(app)
        self.addCleanup(self.client.close)

    def test_home_and_marketplace_serve_the_same_landing_page(self):
        response = self.client.get("/", follow_redirects=False)
        self.assertEqual(response.status_code, 307)
        self.assertEqual(response.headers["location"], "/home")
        home = self.client.get("/home")
        self.assertEqual(home.status_code, 200)
        self.assertEqual(home.content, self.client.get("/marketplace/").content)
        self.assertIn('action="/data"', home.text)
        self.assertIn('href="/data#tasking"', home.text)
        self.assertIn('href="/data#analytics"', home.text)

    def test_data_preserves_links_from_the_previous_entry_point(self):
        response = self.client.get("/?place=21.0285%2C105.8542", follow_redirects=False)
        self.assertEqual(response.status_code, 307)
        self.assertEqual(response.headers["location"], "/data?place=21.0285%2C105.8542")
        data = self.client.get(response.headers["location"])
        self.assertEqual(data.status_code, 200)
        self.assertIn('id="taskingForm"', data.text)
        self.assertIn('id="btnSearch"', data.text)
        self.assertIn('data-workspace-view="analytics"', data.text)
        self.assertIn('id="workspaceAnalytics"', data.text)
        self.assertIn('id="analyticsProviderField"', data.text)
        self.assertIn('id="analyticsSpecProvider"', data.text)

    def test_analytics_route_and_banner_assets(self):
        redirect = self.client.get("/analytics", follow_redirects=False)
        self.assertEqual(redirect.status_code, 307)
        self.assertEqual(redirect.headers["location"], "/data#analytics")
        for asset in (
            "/analytics.css",
            "/workspace-analytics.js",
            "/analytics/images/hero-analytics.webp",
            "/analytics/images/cat-object-detection.webp",
            "/analytics/images/cat-change-detection.webp",
            "/analytics/images/cat-maritime-energy.webp",
            "/analytics/images/cat-flood-disaster.webp",
            "/analytics/images/cat-agri-forestry.webp",
            "/analytics/images/cat-terrain-volume.webp",
        ):
            with self.subTest(asset=asset):
                res = self.client.get(asset)
                self.assertEqual(res.status_code, 200)
                self.assertGreater(len(res.content), 1000)
