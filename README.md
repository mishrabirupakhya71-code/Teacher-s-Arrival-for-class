# ClassBell

Real-time classroom teacher-arrival alerts, attendance roll-call notifications, and printed timetable tracker built as a mobile-first Progressive Web App (PWA) for **B.Sc. B.Ed.**, **B.Com. B.Ed.**, and **B.A. B.Ed.** batches.

## Key Features

- **1-Tap Teacher Arrived Alerts**: Students in the classroom can trigger an instant arrival alert starting **15 minutes before** a scheduled period through the period's end time.
- **Automatic Period End**: Live sessions end automatically once the scheduled timetable period finishes.
- **Batch-Locked Registration Links**: Each stream (`BSC_BED`, `BCOM_BED`, `BA_BED`) has its own invite link (`?join=BSC_BED`, etc.) locking student write permissions to their enrolled batch while keeping other streams read-only.
- **Multi-Room & Major Class Support**: Students can propose split/major classrooms for their batch; admins approve or remove rooms before they go live.
- **Urgent Attendance Alerts & Verification**: Classmates can flag **Attendance Started**, confirm arrivals, or mark false alarms.
- **Printed Timetable Scanner**: Admins can upload a photo or PDF of a printed timetable (`/api/timetable/parse`) to extract weekly periods directly into Firestore.
- **Installable Phone PWA & Battery Optimization**: Works on Android Chrome, Samsung Internet, and iOS Safari/Home Screen with classic Service Worker registration, single-stream Firestore listening for students, visibility-aware timers, and lightweight mobile rendering.

## Tech Stack

- **Frontend**: React 19, TypeScript, Vite, Tailwind CSS, Framer Motion, Lucide Icons
- **PWA**: `vite-plugin-pwa` (Workbox + notification click & fallback Service Workers)
- **Backend**: Express + TypeScript (`server.ts`) with `@google/genai` for timetable parsing
- **Database & Auth**: Firebase Authentication (Google Sign-In) & Cloud Firestore with strict role/batch rules (`firestore.rules`)

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | No | Server port (defaults to `3000`) |
| `GEMINI_API_KEY` | For timetable scanning | Google Gemini API key used by `POST /api/timetable/parse` |
| `APP_URL` | Optional | Public origin URL of the deployed app |

### 3. Configure Firebase

Ensure `firebase-applet-config.json` contains your Firebase web app config (see `firebase-applet-config.example.json` for the expected shape).

Deploy Firestore security rules from `firestore.rules` to your Firebase project:

```bash
firebase deploy --only firestore:rules
```

> Make sure your deployment domain is added under **Firebase Console → Authentication → Settings → Authorized domains** so Google Sign-In works on phones.

### 4. Run Locally

```bash
npm run dev
```

Open `http://localhost:3000`.

### 5. Type-Check & Production Build

```bash
npm run verify   # runs tsc --noEmit && vite build
NODE_ENV=production npm start
```

## Packaging as an Android Studio APK (Optional)

If you want to build an installable Android `.apk` from this repository using Android Studio and Capacitor:

```bash
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap init ClassBell com.classbell.app --web-dir dist
npm run build
npx cap add android
npx cap open android
```

Then register your Android package name (`com.classbell.app`) and SHA-1 fingerprint in Firebase Console so Google Sign-In works inside the APK.

## Project Structure

```text
├── public/                     # PWA icons & Service Worker scripts
├── src/
│   ├── components/             # Dashboard, Timetable, Admin, Alerts, & Install UI
│   ├── data/                   # Built-in default master timetables
│   ├── hooks/                  # PWA install & online status hooks
│   ├── lib/                    # Firebase, Firestore services, & notifications
│   ├── App.tsx                 # Main application shell & live session sync
│   ├── main.tsx                # Entry point & Service Worker bootstrap
│   └── types.ts                # Shared domain types & schedule helpers
├── server.ts                   # Express server + Gemini timetable parser route
├── firestore.rules             # Firestore batch-locked & role-based security rules
├── firebase-blueprint.json     # Firestore data schema blueprint
└── vite.config.ts              # Vite + VitePWA manifest & Workbox configuration
```
