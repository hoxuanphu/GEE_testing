import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.local_access import LocalAccessMiddleware


class LocalAccessTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        app = FastAPI()

        @app.api_route('/api/fixture', methods=['GET', 'POST', 'DELETE'])
        def fixture():
            self.calls.append('handled')
            return {'ok': True}

        app.add_middleware(LocalAccessMiddleware)
        self.client = TestClient(app, base_url='http://127.0.0.1:8018', client=('127.0.0.1', 50000))
        self.addCleanup(self.client.close)

    def test_local_tool_browser_and_direct_navigation_are_allowed(self):
        self.assertEqual(self.client.get('/api/fixture').status_code, 200)
        self.assertEqual(self.client.post('/api/fixture', headers={
            'Origin': 'http://127.0.0.1:8018', 'Sec-Fetch-Site': 'same-origin',
        }).status_code, 200)
        self.assertEqual(self.client.get('/api/fixture', headers={'Sec-Fetch-Site': 'none'}).status_code, 200)
        self.assertEqual(len(self.calls), 3)

    def test_untrusted_request_metadata_is_refused_before_dispatch(self):
        cases = [
            {'Origin': 'null'},
            {'Origin': 'http://localhost:8018'},
            {'Origin': 'http://127.0.0.1:8000'},
            {'Sec-Fetch-Site': 'same-site'},
            {'Sec-Fetch-Site': 'cross-site'},
            {'Host': 'invalid.example:8018'},
            {'Referer': 'http://localhost:8018/fixture'},
            {'X-Forwarded-For': '127.0.0.1'},
            [('Host', '127.0.0.1:8018'), ('Host', 'localhost:8018')],
        ]
        for headers in cases:
            with self.subTest(headers=headers):
                response = self.client.get('/api/fixture', headers=headers)
                self.assertEqual(response.status_code, 403)
                self.assertNotIn('access-control-allow-origin', response.headers)
        self.assertEqual(self.calls, [])

    def test_non_loopback_peer_is_rejected(self):
        with TestClient(self.client.app, base_url='http://localhost:8018', client=('192.0.2.1', 50000)) as client:
            self.assertEqual(client.get('/api/fixture').status_code, 403)
        self.assertEqual(self.calls, [])
