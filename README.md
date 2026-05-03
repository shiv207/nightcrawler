# Nightcrawler

Nightcrawler is a map-first incident reporting prototype inspired by the 2014 film *Nightcrawler*.  
The core idea is simple: a community-powered crime patrol system where people themselves become the surveillance layer.

## Why I Built This

I got inspired by the movie *Nightcrawler* and started thinking about a real-time field tool where:

- anyone can drop a pin at a location
- record and attach footage instantly
- build a live map of incidents from both official datasets and citizen uploads

The product direction is intentionally gritty and operational, like a camera rig + dispatch terminal.

## Screenshots

Movie poster inspiration:

![Nightcrawler Movie Poster](screenshots/Nightcrawlerfilm.jpg)

Main app view:

![Nightcrawler App Screenshot](screenshots/Screenshot%202026-05-04%20at%2012.07.09%E2%80%AFAM.png)

## Why It Is Not Deployed Yet

I have not deployed this yet for two reasons:

1. I am being honest: part of it is laziness right now.
2. More importantly, I am still not 100% confident every flow snaps together cleanly under real usage (especially edge cases in recording/upload/map interactions).

So for now, this is kept as a local-first build while I tighten behavior.

## Tech Stack (Simple Walkthrough)

- **Next.js (App Router)**: frontend shell and API route surface
- **React + TypeScript**: UI interactions and state handling
- **Tailwind CSS + custom CSS**: visual system (map overlays, glass sheets, pin states)
- **Mappls Web SDK**: full-screen interactive map and marker layers
- **Supabase**:
  - Storage for uploaded video blobs
  - Postgres table for incident records
  - Realtime updates for incoming incidents
- **Seed API route (`/api/seed`)**: injects official Bengaluru crime/crash data for the map

## Run Locally

```bash
bun install
bun run dev
```

Then open:

`http://localhost:3000`

## Current Direction

The app is focused on:

- fast pin drop + capture
- ghost/public identity modes
- live incident playback from map pins
- blending official data with user-submitted evidence
