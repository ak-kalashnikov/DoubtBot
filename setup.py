
#!/usr/bin/env python3
"""Configure DoubtBot on Google Chrome for Linux."""

import argparse
import base64
import getpass
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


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

    if any(character.isspace() for character in key):
        return "invalid", "API key contains whitespace."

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
            return (
                "invalid",
                f"API key rejected (HTTP {error.code}).",
            )

        if error.code == 403:
            return (
                "unknown",
                "API access denied. Check permissions.",
            )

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
                mode=0o700,
                parents=True,
                exist_ok=True,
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
    extension_dir: Path,
    override: str | None = None,
) -> str:
    """Calculate the Chrome extension ID automatically."""

    if override is not None:
        extension_id = override.strip()

        if not re.fullmatch(r"[a-p]{32}", extension_id):
            raise SystemExit("Invalid Chrome extension ID.")

        return extension_id

    extension_dir = extension_dir.resolve()
    manifest_path = extension_dir / "manifest.json"

    if not manifest_path.is_file():
        raise SystemExit("Extension manifest missing.")

    manifest = json.loads(manifest_path.read_text())

    if "key" in manifest:
        # Fixed public-key-based extension identity.
        identity = base64.b64decode(
            manifest["key"],
            validate=True,
        )
    else:
        # Chromium's unpacked extension identity on Linux.
        identity = os.fsencode(extension_dir)

    digest = hashlib.sha256(identity).hexdigest()[:32]

    extension_id = digest.translate(
        str.maketrans(
            "0123456789abcdef",
            "abcdefghijklmnop",
        )
    )

    print(f"Chrome extension ID: {extension_id}")

    return extension_id


def get_chrome_config_dir() -> Path:
    """Return Chrome's configuration directory."""

    config = Path(
        os.environ.get(
            "CHROME_CONFIG_HOME",
            os.environ.get(
                "XDG_CONFIG_HOME",
                str(Path.home() / ".config"),
            ),
        )
    )

    return config / "google-chrome"


def is_extension_installed(extension_id: str) -> bool:
    """Detect DoubtBot in existing Chrome profile preferences."""

    chrome_dir = Path(
        os.environ.get(
            "CHROME_USER_DATA_DIR",
            str(get_chrome_config_dir()),
        )
    )

    if not chrome_dir.is_dir():
        return False

    for profile in chrome_dir.iterdir():

        if not profile.is_dir():
            continue

        for filename in ("Preferences", "Secure Preferences"):

            path = profile / filename

            if not path.is_file():
                continue

            try:
                data = json.loads(path.read_text())

                extensions = (
                    data.get("extensions", {})
                    .get("settings", {})
                )

                if extension_id in extensions:
                    print(
                        f"DoubtBot found in Chrome profile: "
                        f"{profile.name}"
                    )
                    return True

            except (OSError, ValueError, TypeError, AttributeError):
                print(f"Could not inspect: {path}")
                continue

    return False


def install_extension(extension_dir: Path) -> None:
    """Guide the user through first-time extension installation."""

    chrome = (
        shutil.which("google-chrome")
        or shutil.which("google-chrome-stable")
    )

    if not chrome:
        raise SystemExit("Google Chrome is not installed.")

    print("\nChrome extension installation")
    print("-" * 40)

    subprocess.Popen(
        [chrome, "chrome://extensions/"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )

    file_manager = shutil.which("xdg-open")

    if file_manager:
        subprocess.Popen(
            [file_manager, str(extension_dir)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )

    print("1. Enable Developer mode in Chrome.")
    print("2. Click 'Load unpacked'.")
    print("3. Select the following directory:")
    print(f"   {extension_dir}")
    print("4. Confirm that Doubt Bot appears in Chrome.")

    input("\nPress Enter after completing installation...")


def main() -> None:
    """Configure the backend and Chrome extension."""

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
    extension_dir = root / "extension"

    if not host.is_file():
        raise SystemExit("Native host missing.")

    if not (extension_dir / "manifest.json").is_file():
        raise SystemExit("Extension manifest missing.")

    manifest = (
        get_chrome_config_dir()
        / "NativeMessagingHosts"
        / f"{HOST_NAME}.json"
    )

    extension_id = get_extension_id(
        extension_dir,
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
        Path.home()
        / ".config"
        / "doubtbot"
        / "gemini.key"
    )

    setup_gemini_key(key_path)

    host.chmod(host.stat().st_mode | 0o100)

    write_private(
        manifest,
        json.dumps(payload, indent=2) + "\n",
    )

    print("Backend configuration completed.")

    # Only open Chrome when the extension is not detected.
    if is_extension_installed(extension_id):
        print("Existing Chrome extension retained.")

    else:
        print("Chrome extension not detected.")

        install_extension(extension_dir)

        if not is_extension_installed(extension_id):
            raise SystemExit(
                "Extension installation could not be verified.\n"
                "Complete installation and rerun setup.py."
            )

        print("Chrome extension installation detected.")

    print("DoubtBot setup completed.")


if __name__ == "__main__":
    main()

