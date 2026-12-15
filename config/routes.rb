# frozen_string_literal: true

Rails.application.routes.draw do
  get  'friendly/quick_issue/bootstrap', to: 'friendly_quick_issues#bootstrap', as: 'friendly_quick_issue_bootstrap', format: false
  post 'friendly/quick_issue',           to: 'friendly_quick_issues#create',    as: 'friendly_quick_issue', format: false
  post 'friendly/quick_issue/draft',     to: 'friendly_quick_issues#draft',     as: 'friendly_quick_issue_draft', format: false

  get  'friendly/issue_drawer/:id',
       to: 'friendly_issue_drawers#show',
       as: 'friendly_issue_drawer', constraints: { id: /\d+/ }, format: false
  post 'friendly/issue_drawer/:id/checklist',
       to: 'friendly_issue_drawers#add_checklist_items',
       as: 'friendly_issue_drawer_checklist', constraints: { id: /\d+/ }, format: false
  post 'friendly/issue_drawer/:id/checklist/reorder',
       to: 'friendly_issue_drawers#reorder_checklist',
       as: 'friendly_issue_drawer_reorder_checklist', constraints: { id: /\d+/ }, format: false
  patch 'friendly/issue_drawer/:id/checklist/:item_id',
        to: 'friendly_issue_drawers#update_checklist_item',
        as: 'friendly_issue_drawer_checklist_item', constraints: { id: /\d+/, item_id: /\d+/ }, format: false
  delete 'friendly/issue_drawer/:id/checklist/:item_id',
         to: 'friendly_issue_drawers#destroy_checklist_item',
         constraints: { id: /\d+/, item_id: /\d+/ }, format: false
  post 'friendly/issue_drawer/:id/checklist/:item_id/toggle',
       to: 'friendly_issue_drawers#toggle_checklist_item',
       as: 'friendly_issue_drawer_toggle_checklist',
       constraints: { id: /\d+/, item_id: /\d+/ }, format: false

  patch 'friendly/issues/:id/dates',
        to: 'friendly_issue_dates#update',
        as: 'friendly_issue_dates', constraints: { id: /\d+/ }, format: false
  patch 'friendly/calendar/preferences',
        to: 'friendly_calendar_preferences#update',
        as: 'friendly_calendar_preferences', format: false
  patch 'friendly/member_mode/preferences',
        to: 'friendly_member_mode_preferences#update',
        as: 'friendly_member_mode_preferences', format: false

  post   'friendly/pins/:issue_id', to: 'friendly_pins#create', as: 'friendly_pin',
                                    constraints: { issue_id: /\d+/ }, format: false
  delete 'friendly/pins/:issue_id', to: 'friendly_pins#destroy',
                                    constraints: { issue_id: /\d+/ }, format: false
  post   'friendly/pins', to: 'friendly_pins#bulk_create', as: 'friendly_pins', format: false
  delete 'friendly/pins', to: 'friendly_pins#bulk_destroy', format: false

  inline_constraints = { id: /\d+/, field: /subject|status_id|assigned_to_id|due_date|description|priority_id|done_ratio|start_date|fixed_version_id|category_id|cf_\d+/ }
  get   'friendly/issues/:id/inline/:field', to: 'friendly_inline_edits#show',
                                             as: 'friendly_inline_edit', constraints: inline_constraints, format: false
  patch 'friendly/issues/:id/inline/:field', to: 'friendly_inline_edits#update',
                                             constraints: inline_constraints, format: false

  get 'friendly/search', to: 'friendly_search#index', as: 'friendly_search', format: false
end
