# DoubtBot V0

A browser-based learning assistant that lets users ask questions
about webpage content and explore branching conversations without
leaving their reading environment.

## Features

- Webpage content extraction and text selection
- Source-anchored conversations
- Interactive conversation branching
- Automatic local conversation storage
- Temporary conversations
- Gemini integration
- Offline Mock provider
- Advanced context inspection

## Requirements

- Linux
- Google Chrome
- Python 3.10+
- Gemini API key (optional for Mock mode)

No additional runtime packages, database, Docker container,
or background server is required.

## Installation

1. Download or clone this repository.
2. Open chrome://extensions in Google Chrome.
3. Enable Developer mode.
4. Click Load unpacked and select the extension directory.
5. Copy the extension ID displayed by Chrome.
6. From the project directory, run:

   python3 setup.py

7. Enter the extension ID and optionally a Gemini API key.
8. Reload the extension and pin it to the browser toolbar.

## Usage

Open a webpage and click the DoubtBot extension icon to capture
its content. Enter a question and select an anchor.

Use the conversation graph to revisit previous questions or
create alternative branches.

Select Mock to test without an API key.

## Architecture

    Chrome extension
          |
    Native Messaging
          |
    Python backend
          |
    Gemini / Mock

The extension handles the interface, webpage extraction,
conversation graphs and local storage.

The Python backend handles request validation, credentials
and provider communication.

## Project Structure

    extension/     Chrome extension
    backend/       Python native messaging backend
    tests/         Automated and browser tests
    setup.py       Installation script

## Privacy

Saved conversations are stored locally in Chrome.
Temporary conversations use browser session storage.

Gemini requests transmit the selected source text, question
and enabled conversational context to Google's API.

Temporary mode does not prevent external provider retention.

API credentials are stored outside the project directory.

## Development and Testing

Node.js is required for JavaScript development tests only.

    npm test
    python3 -m unittest discover -s tests -p 'test_*.py' -v

## Release

V0 — Initial functional release.

Currently tested on Ubuntu and Google Chrome.
