#!/usr/bin/env python3
"""Configure DoubtBot on Google Chrome for Linux."""

import argparse
import getpass
import json
import os
import re
import sys
import tempfile

from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError


GEMINI_URL = (
    "https://generativelanguage.googleapis.com/v1beta/models"
)

HOST_NAME = "com.doubtbot.backend"


def write_private(path: Path, data: str) -> None:
    """Write a file atomically with private permissions."""

    path.parent.mkdir(parents=True, exist_ok=True)

    fd, name = tempfile.mkstemp(dir=path.parent)

    try:
        with os.fdopen(fd, "w") as stream:
            stream.write(data)

        os.replace(name, path)

    finally:
        if os.path.exists(name):
            os.unlink(name)


def validate_gemini_key(key: str) -> tuple[str, str]:
    """Check whether Google accepts the supplied API key."""

    if not key:
        return "invalid", "Empty API key."

    request = Request(
        GEMINI_URL,
        headers={"x-goog-api-key": key},
        method="GET",
    )

    try:
        with urlopen(request, timeout=15) as response:
            if response.status == 200:
                return "valid", "Gemini API key accepted."

        return "unknown", "Unexpected API response."

    except HTTPError as error:
        try:
            details = json.loads(error.read()).get("error", {})
            message = details.get("message", "").lower()

            reasons = {
                item.get("reason")
                for item in details.get("details", [])
                if isinstance(item, dict)
            }

        except (ValueError, TypeError, AttributeError):
            message = ""
            reasons = set()

        if (
            error.code == 401
            or "API_KEY_INVALID" in reasons
            or "API_KEY_EXPIRED" in reasons
            or "api key not valid" in message
            or "api key expired" in message
            or "api key was reported as leaked" in message
        ):
            return "invalid", f"API key rejected (HTTP {error.code})."

        if error.code == 403:
            return "unknown", "API access denied. Check permissions."

        if error.code == 429:
            return "unknown", "Gemini API rate limit reached."

        return "unknown", f"Gemini API error: HTTP {error.code}."

    except (URLError, TimeoutError):
        return "unknown", "Could not connect to Gemini API."


def setup_gemini_key(key_path: Path) -> None:
    """Retain a valid key or request a validated replacement."""

    if key_path.exists():
        key_path.chmod(0o600)
        key = key_path.read_text().strip()

        print("Checking existing Gemini API key...")

        status, message = validate_gemini_key(key)
        print(message)

        if status == "valid":
            print("Existing Gemini key retained.")
            return

        if status == "unknown":
            raise SystemExit(
                "Unable to verify Gemini key. "
                "Existing key left unchanged."
            )

        print("A replacement Gemini API key is required.")

    while True:
        key = getpass.getpass(
            "Gemini API key (Enter to use Mock only): "
        ).strip()

        if not key:
            key_path.unlink(missing_ok=True)
            print("Mock-only mode selected.")
            return

        print("Validating new Gemini API key...")

        status, message = validate_gemini_key(key)
        print(message)

        if status == "valid":
            key_path.parent.mkdir(
                mode=0o700, parents=True, exist_ok=True
            )
            key_path.parent.chmod(0o700)

            write_private(key_path, key + "\n")

            print("New Gemini API key securely saved.")
            return

        if status == "unknown":
            raise SystemExit(
                "Validation unavailable. "
                "No new key was saved."
            )

        print("Invalid key. Please try again.")


def get_extension_id(
    manifest: Path,
    host: Path,
    extension_dir: Path,
    override: str | None = None,
) -> str:
    """Reuse an existing registration or request an ID."""

    if override is not None:
        extension_id = override.strip()

    elif manifest.exists():
        existing = json.loads(manifest.read_text())
        origins = existing.get("allowed_origins", [])

        if (
            existing.get("name") == HOST_NAME
            and existing.get("path") == str(host)
            and len(origins) == 1
        ):
            match = re.fullmatch(
                r"chrome-extension://([a-p]{32})/",
                origins[0],
            )

            if match:
                extension_id = match.group(1)

                print(
                    f"Existing extension ID retained: "
                    f"{extension_id}"
                )

                return extension_id

        extension_id = ""

    else:
        extension_id = ""

    if not extension_id:
        print(
            "Open chrome://extensions, enable Developer "
            "mode, and Load unpacked:"
        )
        print(extension_dir)

        extension_id = input(
            "Paste the extension ID shown by Chrome: "
        ).strip()

    if not re.fullmatch(r"[a-p]{32}", extension_id):
        raise SystemExit("Invalid Chrome extension ID.")

    return extension_id


def main() -> None:
    if (
        not sys.platform.startswith("linux")
        or sys.version_info < (3, 10)
    ):
        raise SystemExit(
            "This release requires Linux and Python 3.10+."
        )

    parser = argparse.ArgumentParser()

    parser.add_argument(
        "--extension-id",
        help="Override the existing Chrome extension ID.",
    )

    args = parser.parse_args()

    root = Path(__file__).resolve().parent
    host = root / "backend" / "native_host.py"

    if not host.is_file():
        raise SystemExit("Native host missing.")

    config = Path(
        os.environ.get(
            "XDG_CONFIG_HOME",
            str(Path.home() / ".config"),
        )
    )

    manifest = (
        config
        / "google-chrome"
        / "NativeMessagingHosts"
        / f"{HOST_NAME}.json"
    )

    extension_id = get_extension_id(
        manifest,
        host,
        root / "extension",
        args.extension_id,
    )

    payload = {
        "name": HOST_NAME,
        "description": "Doubt Bot native backend",
        "path": str(host),
        "type": "stdio",
        "allowed_origins": [
            f"chrome-extension://{extension_id}/"
        ],
    }

    if manifest.exists():
        existing = json.loads(manifest.read_text())

        if existing != payload:
            print(
                "An existing native-host registration "
                "would be replaced."
            )

            if input("Replace it? [y/N] ").strip().lower() != "y":
                raise SystemExit("No changes made.")

            backup = manifest.with_suffix(".json.previous")

            if not backup.exists():
                write_private(backup, manifest.read_text())

    key_path = (
        Path.home() / ".config" / "doubtbot" / "gemini.key"
    )

    setup_gemini_key(key_path)

    host.chmod(host.stat().st_mode | 0o100)

    write_private(
        manifest,
        json.dumps(payload, indent=2) + "\n",
    )

    print("DoubtBot setup completed.")
    print("Reload the extension and refresh the webpage.")


if __name__ == "__main__":
    main()

