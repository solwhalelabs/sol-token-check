import datetime as dt
import socket
import unittest
from unittest import mock

NOW = dt.datetime(2026, 11, 28, 12, 0, 0, tzinfo=dt.timezone.utc)


class NoNetworkTestCase(unittest.TestCase):
    """Fails any test that tries to open a socket."""

    def setUp(self):
        def boom(*a, **k):
            raise AssertionError("network access attempted in a test")
        p1 = mock.patch.object(socket.socket, "connect", boom)
        p2 = mock.patch("socket.create_connection", boom)
        p1.start(); p2.start()
        self.addCleanup(p1.stop); self.addCleanup(p2.stop)

    def ids(self, report_or_flags):
        flags = report_or_flags["flags"] if isinstance(report_or_flags, dict) else report_or_flags
        return {f["id"]: f for f in flags}
