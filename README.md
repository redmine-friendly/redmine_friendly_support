<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/redmine-friendly/brand/main/assets/logos/logo-dark.svg">
  <img alt="Redmine Friendly" src="https://raw.githubusercontent.com/redmine-friendly/brand/main/assets/logos/logo-light.svg" width="260">
</picture>

# Redmine Friendly Support

The companion plugin of the [Redmine Friendly Theme](https://github.com/redmine-friendly/redmine_friendly_theme): create issues from a popup, read them in a side panel and edit them in place.

[![Release](https://img.shields.io/github/v/release/redmine-friendly/redmine_friendly_support?color=C93630)](https://github.com/redmine-friendly/redmine_friendly_support/releases/latest)
![Redmine 6.0, 6.1 and 7.0](https://img.shields.io/badge/Redmine-6.0%20%7C%206.1%20%7C%207.0-142B49)
[![License: GPL-2.0](https://img.shields.io/github/license/redmine-friendly/redmine_friendly_support?color=52647A)](LICENSE)

**[Documentation](https://redmine-friendly.github.io/support/)**: installation, usage and settings with screenshots.

A theme can only change how pages look; this plugin adds the features that need a server: creating an issue from a popup, an issue detail panel, editing issue fields in place, pinned issues, live search and more. It is made for Redmine 6 and every feature has its own switch.

![Issue side panel over the issue list with the assignee, due date, description, checklist and a comment box](https://raw.githubusercontent.com/redmine-friendly/redmine_friendly_support/main/docs/images/issue-panel.png)

The picture uses demo data. The checklist in the panel comes from [Redmine Friendly Checklists](https://github.com/redmine-friendly/redmine_friendly_checklists).

## Features

Click a feature to see a picture of it, or look at [all screenshots](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md).

| Feature | What it does | Setting |
|---|---|---|
| [Quick issue popup](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#quick-issue-popup) | "New issue" opens a small popup (subject, project, tracker, description, more options). "Full form" and validation errors continue in the standard form without losing the typed data. | `quick_issue_popup`, `after_create` |
| [Inline add row](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#inline-add-row) | A row above the project issue list: type a subject, press Enter, the issue is created with the default tracker. | `quick_issue_inline_row` |
| [Issue drawer](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#issue-drawer) | A click on an issue in a list opens a side panel with status, assignee, due date, description and comments, and a comment box. | `drawer_panel` |
| [Inline editing](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#inline-editing) | Double click edits a field in place in the issue list, in the drawer and on the issue page. The same permission, workflow and validation rules apply as in the standard form; every save writes a history entry and sends the usual notifications; a concurrent change is reported as a conflict. | `inline_edit` |
| [Quick comment](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#quick-comment) | A one-line comment box on the issue page that expands into the editor; the new comment appears without a reload. Works without JavaScript too. | `quick_comment` |
| [Issue page layout](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#issue-page-layout) | Issue properties in a side panel next to the description, empty fields hidden, change history behind a button, subtasks and related issues limited to open ones until "Show all". | `issue_layout` |
| [Live search](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#live-search) | Typing in the header search box shows matching issues (by number or subject) and projects the user can see. Enter still runs the standard search. | `live_search` |
| [Pinned issues](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#pinned-issues) | Users pin issues (at most 50, private). Pins show in a My page block, in the issue list filter "Pinned" and in the context menu. | `pinned_issues` |
| [My page blocks](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#my-page-blocks) | Count tiles (My open, Overdue, This week, Next week) and lists of issues by due date; optional default layout for users without a saved one. | `mypage_stats`, `mypage_due_lists`, `mypage_list_count`, `mypage_default_layout` |
| [Project overview](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#project-overview) | "Tasks by status" tiles linking to the filtered issue list, counts of nested subprojects, members shown by group. | `project_overview_tiles`, `project_overview_subproject_counts`, `project_overview_member_mode` |
| [Calendar](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#calendar) | Drag an issue to another day to change its start or due date; a "Due dates only" toggle hides start-day chips. | `calendar_drag`, `calendar_start_chips` |
| [Default due date](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#settings) | A new issue without a due date gets start date (or today) plus a configurable number of days. | `default_due_date`, `default_due_date_days` |
| [Home page](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#settings) | A signed-in user opening `/` is redirected to My page, the project list or the issue list. | `home_page` |
| [Default comment order and history tab](https://github.com/redmine-friendly/redmine_friendly_support/blob/main/docs/screenshots.md#settings) | Defaults for users who have not chosen their own in My account. | `default_comments_sorting`, `default_history_tab` |

The quick issue popup, the inline add row and the issue drawer are drawn by the Redmine Friendly Theme and need it. The default due date, the calendar features, the quick comment, the home page redirect and the pinned issues (issue page button, My page block, filter, context menu) work with any theme.

## Requirements

- Redmine 6.0, 6.1 or 7.0; tested on 6.1.5 and 7.0.4 with PostgreSQL
- [Redmine Friendly Theme](https://github.com/redmine-friendly/redmine_friendly_theme) for the features listed above; keep the theme and the plugin on releases of the same date

No additional gems and no database tables: the plugin stores its data in plugin settings and user preferences.

## Works well with

Optional: with [redmine_searchable_selectbox](https://github.com/farend/redmine_searchable_selectbox) installed, the project, status and assignee selects in the quick issue popup and in inline editing become searchable.

## Download

Get the latest release zip (`redmine_friendly_support-X.Y.Z.zip`) from the [releases page](https://github.com/redmine-friendly/redmine_friendly_support/releases/latest). The zip contains the plugin directory, ready to unpack. Alternatively clone this repository; a release is a tag `vX.Y.Z`.

## Installation

1. Put the plugin into `REDMINE_ROOT/plugins/` so that the directory is named exactly `redmine_friendly_support`. Either unpack the release zip there, or clone the repository:

   ```sh
   cd REDMINE_ROOT/plugins
   git clone https://github.com/redmine-friendly/redmine_friendly_support.git
   ```

2. Precompile assets if your installation does so (`bundle exec rake assets:precompile RAILS_ENV=production`).
3. Restart Redmine.

There is no migration to run.

## Activation

The plugin is enabled right after installation with the recommended defaults; there are no permissions to grant. Every feature respects the standard Redmine permissions of the current user.

1. Install and select the Redmine Friendly Theme (Administration > Settings > Display) to get the popup, the inline add row and the drawer.
2. Review the switches in Administration > Plugins > Redmine Friendly Support > Configure. **Enabled** is the master switch: when it is off the plugin does nothing and its endpoints refuse requests.
3. Users add the My page blocks through My page > Add block (the blocks are named "... (Friendly)").

To write the default comment order and history tab to all active users (they can change it later):

```sh
bundle exec rake redmine_friendly_support:apply_preference_defaults CONFIRM=1 RAILS_ENV=production
```

Without `CONFIRM=1` the task only counts the users it would change.

## Upgrade

Replace the plugin directory with the new version, precompile assets if you do so, and restart Redmine. Switches that are on by default count as on when they are missing from already saved settings. Read `CHANGELOG.md` first.

## Uninstallation

1. Remove the "Pinned" filter from saved issue queries. Without the plugin Redmine treats it as a column of the issues table and such a query fails.
2. Delete `plugins/redmine_friendly_support` and restart Redmine.

To switch everything off without removing the plugin, untick **Enabled** in the plugin settings.

## Endpoints

All plugin endpoints live under `/friendly/...` and are not a REST API: they need a signed-in session and the CSRF token, an API key is not accepted, and JSON is negotiated only with the `Accept` header.

## Related projects

- [Redmine Friendly Theme](https://github.com/redmine-friendly/redmine_friendly_theme): required for the quick issue popup, the inline add row and the issue drawer.
- [Redmine Friendly Checklists](https://github.com/redmine-friendly/redmine_friendly_checklists): optional. Adds a checklist to the issue drawer and to the quick issue popup, and live search also matches the text of checklist items.
- [Redmine Friendly My Work](https://github.com/redmine-friendly/redmine_friendly_my_work): optional. The quick issue popup can also create a personal task.
- [Redmine Friendly Recurring Tasks](https://github.com/redmine-friendly/redmine_friendly_recurring_tasks): optional. The quick issue popup offers the repeat rule.

An optional plugin that is missing or disabled only turns its integration off.

## Development

Ruby tests run from `REDMINE_ROOT` against a test database:

```sh
bundle exec rake redmine:plugins:test NAME=redmine_friendly_support RAILS_ENV=test
```

JavaScript tests (`test/js/`) use Node.js with jsdom and page fixtures from the theme repository. Clone the theme next to the plugin and run `npm install` there, or point `RF_THEME_DIR` at it (absolute path):

```sh
RF_THEME_DIR=/path/to/redmine_friendly_theme node --test test/js/*.test.mjs
```

## Contributing

Bug reports and ideas are welcome in [issues](https://github.com/redmine-friendly/redmine_friendly_support/issues). Please read the [contributing guide](https://github.com/redmine-friendly/.github/blob/main/CONTRIBUTING.md) first.

## License

GNU General Public License v2, see `LICENSE`. Copyright notice in `NOTICE`.

---

Part of the [Redmine Friendly](https://github.com/redmine-friendly) ecosystem.
