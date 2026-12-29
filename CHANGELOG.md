# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- **Arbor (phone version)**: Home is now the living farm, a small 3D island drawn from your own records. Every planting
  stands where you tapped, in metres, on the same land as the Land Map, and the land grows as you add to it. The
  round button is always the next job: place a planting, count it plant by plant, finish cutting or trimming, or look
  at the pond. A phone that cannot draw it gets the earlier home, and anyone can switch between the two.
- **Arbor (phone version)**: count a planting one plant at a time, with undo. Each plant keeps the day it was last seen
  and what was seen. The job screens are in English and Hindi.
- **Arbor (phone version)**: plant a mixed forest patch in layers, each plant with its own record and place, and see which
  neighbours lived.
- **Arbor (phone version)**: add a batch of up to 500 plants of one kind in one go, each with its own code. Home
  shows how many of each batch are alive and dead.
- **Arbor (phone version)**: mark a tree dead with a date and a likely cause, or take the mark back. The tree keeps
  its record and history, and is counted apart from the living.
- **Arbor**: the tree list goes past 100 trees, with a button for the next 100.
- **Docs**: Comprehensive long-term vision plan with use cases, personas, and module roadmaps in `docs/vision/`.
- **Docs**: Open-source infrastructure files (`LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`).
- **Core**: Multi-tenant database migrations (`projects`, `project_members`).
- **Core**: ProjectSwitcher UI component for managing multiple farms under one account.

### Changed
- Refactored routes to use multi-tenant `project_id` scoping (WIP).

## [0.1.0] - 2026-03-?? (Current Beta)

### Added
- **Arbor**: Core tree lifecycle management (add, edit, delete trees).
- **Arbor**: Ability to log tree health observations and activity tasks.
- **Arbor**: Google Drive integration for seamless tree photo uploads.
- **Arbor**: Custom canvas map picker with X/Y coordinate placement.
- **Arbor**: Dedicated `PublicTree` page viewable via randomized access code.
- **Arbor**: Species dictionary management.
- **Arbor**: Land zones management.
- **Auth**: JWT-based authentication with `owner`, `employee`, and `volunteer` roles.
- **UI**: Farm owner dashboard with high-level statistics.
- **UI**: Field worker landing page with assigned tasks.
- **PWA**: Configured as a Progressive Web App (PWA) with install manifest.
