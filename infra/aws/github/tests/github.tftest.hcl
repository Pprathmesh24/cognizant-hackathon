mock_provider "aws" {
  mock_resource "aws_iam_openid_connect_provider" {
    defaults = { arn = "arn:aws:iam::123456789012:oidc-provider/token.actions.githubusercontent.com" }
  }
}
variables {
  account_id = "123456789012"
  subject    = "repo:Pprathmesh24@136512949/vow-cognizant-hackathon@1514508319:environment:aws-ops"
}
run "one_job_and_three_permissions" {
  command = apply
  assert {
    condition     = jsondecode(aws_iam_role.run.assume_role_policy).Statement[0].Condition.StringEquals["token.actions.githubusercontent.com:sub"] == var.subject && !strcontains(aws_iam_role.run.assume_role_policy, "StringLike")
    error_message = "The trust is wider than one environment of one repository."
  }
  assert {
    condition     = length(jsondecode(aws_iam_role_policy.run.policy).Statement) == 3 && !strcontains(aws_iam_role_policy.run.policy, "Delete") && !strcontains(aws_iam_role_policy.run.policy, "Create")
    error_message = "The job can do more than run one batch."
  }
}
run "refuses_a_wildcard" {
  command = plan
  variables {
    subject = "repo:example/*:environment:aws-ops"
  }
  expect_failures = [var.subject]
}
run "refuses_any_branch" {
  command = plan
  variables {
    subject = "repo:example/vow:ref:refs/heads/main"
  }
  expect_failures = [var.subject]
}
