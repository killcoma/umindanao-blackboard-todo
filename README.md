# UMindanao Blackboard Ultra — To Do

A lightweight userscript for **University of Mindanao Blackboard Learn Ultra** (`umindanao.blackboard.com/ultra/`) that adds a **To Do** tab to pull every unsubmitted assignment, quiz, and discussion board across your enrolled courses into one sorted list.

## Features
- **Unsubmitted Activity Scanner:** Queries your active courses and lists pending or overdue coursework sorted by due date.
- **Modular Term / Semester Filter:** Automatically detects enrolled academic terms (e.g., `2026-2027_2NDSEM-1STTERM`) and lets you filter by latest term, specific term, or all terms.
- **Ignore Lists:** Hide individual optional tasks (**Ignore**) or entire non-graded shells (**Ignore Course**), saved locally in your browser with one-click restore.
- **Fast Landing & Keep-Alive:** Redirects initial login straight to `/ultra/course` and pings your session every 10 minutes to prevent idle logouts.
- **Desktop & Mobile Support:** Injects directly into the left navigation sidebar on desktop or displays a floating **To Do** button on narrow/mobile screens.

## Installation

1. Install a userscript manager for your browser:
   - **Desktop (Chrome / Edge / Brave / Firefox):** [Violentmonkey](https://violentmonkey.github.io/) or [Tampermonkey](https://www.tampermonkey.net/)
   - **Android:** [Firefox](https://www.mozilla.org/firefox/browsers/mobile/android/) or [Edge Canary](https://play.google.com/store/apps/details?id=com.microsoft.emmx.canary) + Violentmonkey
3. Click the direct install link below and confirm installation in your userscript manager:
   - **[Install Script (Raw)](https://raw.githubusercontent.com/killcoma/umindanao-blackboard-todo/refs/heads/main/umindanao-todo.user.js)**
4. Log in to [UMindanao Blackboard](https://umindanao.blackboard.com/ultra/) and click **To Do** at the bottom of the left sidebar.

## Privacy & Permissions
- Runs strictly on `https://umindanao.blackboard.com/ultra/*`.
- Uses your existing browser login session (`credentials: 'include'`) to read your own gradebook columns locally—no data is sent to any external server.
