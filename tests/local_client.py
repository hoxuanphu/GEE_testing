"""Test clients for the desktop application's public loopback API."""
from fastapi.testclient import TestClient


def local_client(app, **kwargs):
    return TestClient(app, base_url='http://127.0.0.1:8000', client=('127.0.0.1', 50000), **kwargs)
