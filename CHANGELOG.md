# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/), versions follow [SemVer](https://semver.org/). Until 1.0.0 the endpoints and markup may still change.

## [Unreleased]

## [0.26.2] - 2026-12-17

### Fixed

- Works with Redmine 7.0. The right column of issue properties no longer has an extra indent there.

## [0.26.1] - 2026-12-17

### Fixed

- Issue page: subjects of subtasks and related issues no longer break letter by letter in a narrow column. The subject has its own line, with the status, assignee and dates below it.
- Issue page on phones: closed subtasks and related issues stay hidden behind "Show all" with the cards of the theme.

## [0.26.0] - 2026-12-16

### Changed

- Text buttons and links follow the new theme variable `--rf-link` (theme 0.11.0); with an older theme they use `--rf-accent` as before.
- Fallback colours for other themes follow the new navy palette.

### Fixed

- Issue page: long text without spaces in the description wraps and no longer runs under the side panel with issue properties.

## [0.25.0] - 2026-10-27

First public release.

- Quick issue popup and inline "add issue" row.
- Issue detail drawer with comments.
- Inline editing in the issue list, in the drawer and on the issue page.
- Quick comment box on the issue page and a two-column issue page layout.
- Live search in the header.
- Pinned issues with a My page block, an issue list filter and a context menu entry.
- My page blocks: count tiles and due lists, default layout for new users.
- Project overview: issue tiles by status, subproject counts, members by group.
- Calendar: drag and drop of start and due dates, "due dates only" toggle.
- Default due date for new issues and a configurable home page after sign-in.
