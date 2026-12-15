# frozen_string_literal: true

module RedmineFriendlySupport
  # Number of visible direct subprojects of each visible direct child of a
  # project, keyed by the child's to_param (what core puts in its href).
  # Matches the /projects card, which also counts direct children only.
  class SubprojectCounts
    def initialize(project, user = User.current, children: nil)
      @project = project
      @user = user
      @children = children
    end

    def counts
      kids = @children || @project.children.visible(@user).to_a
      return {} if kids.empty?

      grouped = Project.visible(@user).where(parent_id: kids.map(&:id)).group(:parent_id).count
      kids.each_with_object({}) do |child, result|
        n = grouped[child.id].to_i
        result[child.to_param] = n if n.positive?
      end
    end
  end
end
