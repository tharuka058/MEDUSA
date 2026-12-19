"""Exercise the Windows launcher in a disposable workspace with mocked Docker/downloads."""

from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


class LauncherTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        (self.root / "scripts").mkdir()
        shutil.copy(ROOT / "scripts/local.ps1", self.root / "scripts/local.ps1")
        shutil.copy(ROOT / ".env.example", self.root / ".env.example")

    def run_launcher(self, arguments="-NoBrowser", *, volume=False, fail=False, corrupt=False):
        harness = self.root / "harness.ps1"
        harness.write_text(
            "function global:docker {\n"
            "  Add-Content -LiteralPath (Join-Path $PSScriptRoot 'calls.txt') -Value ($args -join ' ')\n"
            "  $global:LASTEXITCODE = 0\n"
            "  if ($args[0] -eq 'info') { 'linux'; return }\n"
            + ("  if ($args[0] -eq 'volume') { 'existing-medusa-volume'; return }\n" if volume else "")
            + ("  if ($args -contains 'up') { $global:LASTEXITCODE = 1 }\n" if fail else "")
            + "}\n"
            + ("function global:Invoke-WebRequest { param([switch]$UseBasicParsing, $Uri, $OutFile, $TimeoutSec) [IO.File]::WriteAllText($OutFile, 'corrupt') }\n" if corrupt else "")
            + f"& (Join-Path $PSScriptRoot 'scripts/local.ps1') {arguments}\nexit $LASTEXITCODE\n",
            encoding="utf-8",
        )
        return subprocess.run(
            ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(harness)],
            capture_output=True, text=True, timeout=30,
        )

    def test_first_start_generates_matching_credentials_and_preserves_on_restart(self):
        result = self.run_launcher()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        original = (self.root / ".env").read_bytes()
        values = dict(line.split("=", 1) for line in original.decode().splitlines() if line and not line.startswith("#"))
        self.assertEqual(len(values["JWT_SECRET_KEY"]), 64)
        self.assertNotEqual(values["POSTGRES_PASSWORD"], values["APP_DB_PASSWORD"])
        self.assertIn(values["APP_DB_PASSWORD"], values["DATABASE_URL"])
        self.assertIn(values["POSTGRES_PASSWORD"], values["MIGRATOR_DATABASE_URL"])
        self.assertNotIn("replace-with-", original.decode())
        result = self.run_launcher()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual((self.root / ".env").read_bytes(), original)

    def test_missing_config_with_existing_database_stops_before_start(self):
        result = self.run_launcher(volume=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.root / ".env").exists())
        self.assertNotIn("compose up", (self.root / "calls.txt").read_text())

    def test_start_failure_never_reports_ready(self):
        result = self.run_launcher(fail=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertNotIn("MEDUSA is ready", result.stdout)

    def test_stop_keeps_volumes(self):
        shutil.copy(self.root / ".env.example", self.root / ".env")
        result = self.run_launcher("stop")
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        calls = (self.root / "calls.txt").read_text()
        self.assertIn("compose down", calls)
        self.assertNotIn("--volumes", calls)
        self.assertNotIn(" -v", calls)

    def test_corrupt_model_download_rejected_without_replacing_existing_file(self):
        cache = self.root / ".model-cache"
        cache.mkdir()
        target = cache / "deepfake_hybrid_final.onnx"
        target.write_bytes(b"existing")
        result = self.run_launcher("model", corrupt=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Checksum verification failed", result.stdout)
        self.assertEqual(target.read_bytes(), b"existing")
        self.assertEqual(list(cache.glob(".download-*")), [])


if __name__ == "__main__":
    unittest.main()
