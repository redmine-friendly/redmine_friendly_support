# frozen_string_literal: true

module RedmineFriendlySupport
  # Project members by role for the "groups" mode of the overview members
  # card. Same source as core Project#principals_by_role (active memberships),
  # but each user role is classified by the root of its inherited_from chain:
  # rooted in a Group -> shown inside that group's expander, otherwise (own
  # role, role inherited from a parent project, missing ancestor, cycle) ->
  # shown by name. A user rooted in a group that is not listed in the same
  # role is shown by name too, so nobody visible in core disappears.
  # Built-in groups (Non member, Anonymous) have no users: shown by name.
  class MemberGroups
    def initialize(project)
      @project = project
    end

    def roles
      @roles ||= build
    end

    def any_group?
      roles.any? { |row| row[:groups].any? }
    end

    private

    def build
      members = @project.memberships.active.includes(:principal, member_roles: :role).to_a
      pairs = members.flat_map { |m| m.member_roles.map { |mr| [m.principal, mr] } }
      info = {}
      pairs.each { |principal, mr| info[mr.id] = [mr.inherited_from, principal] }
      load_ancestors(info)

      rows = Hash.new { |h, role| h[role] = { groups: {}, users: [], via: Hash.new { |v, g| v[g] = [] } } }
      pairs.each do |principal, mr|
        row = rows[mr.role]
        if principal.is_a?(Group) && !principal.builtin?
          row[:groups][principal] = true
        else
          root = root_principal(mr.id, info)
          if root.is_a?(Group)
            row[:via][root] << principal
          else
            row[:users] << principal
          end
        end
      end

      rows.keys.sort.filter_map do |role|
        row = rows[role]
        groups = row[:groups].keys.sort.map { |g| { group: g, users: row[:via][g].uniq.sort } }
        stray = row[:via].reject { |g, _| row[:groups].key?(g) }.values.flatten
        users = (row[:users] + stray).uniq.sort
        next if groups.empty? && users.empty?

        { role: role, groups: groups, users: users }
      end
    end

    def load_ancestors(info)
      pending = info.values.map(&:first).compact.uniq - info.keys
      until pending.empty?
        MemberRole.where(id: pending).includes(member: :principal).each do |mr|
          info[mr.id] = [mr.inherited_from, mr.member&.principal]
        end
        (pending - info.keys).each { |id| info[id] = [nil, nil] }
        pending = info.values.map(&:first).compact.uniq - info.keys
      end
    end

    def root_principal(id, info)
      seen = {}
      until seen[id]
        seen[id] = true
        parent, principal = info[id]
        return principal if parent.nil?

        id = parent
      end
      nil
    end
  end
end
