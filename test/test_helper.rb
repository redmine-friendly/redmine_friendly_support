# frozen_string_literal: true

require File.expand_path(File.dirname(__FILE__) + '/../../../test/test_helper')

# minitest/mock is a separate gem since Minitest 6 (Redmine 7), so the few stubs are done here.
module SingletonStub
  def stub_singleton(object, name, replacement)
    original = object.method(name)
    object.define_singleton_method(name) { |*args, **opts| replacement.call(*args, **opts) }
    yield
  ensure
    object.define_singleton_method(name, original)
  end
end
ActiveSupport::TestCase.include(SingletonStub)
