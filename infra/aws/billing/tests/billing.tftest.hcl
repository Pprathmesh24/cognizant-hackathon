mock_provider "aws" {}
variables {
  account_id  = "123456789012"
  owner_email = "owner@example.com"
}
run "two_budgets_that_only_send_mail" {
  command = plan
  assert {
    condition     = aws_budgets_budget.charged.cost_types[0].include_credit && !aws_budgets_budget.used.cost_types[0].include_credit
    error_message = "One budget must count credits and the other must not."
  }
  assert {
    condition     = toset([for n in aws_budgets_budget.used.notification : n.threshold if n.notification_type == "ACTUAL"]) == toset([2, 5, 10])
    error_message = "The owner asked for notices at $2, $5 and $10."
  }
  assert {
    condition     = length([for n in aws_budgets_budget.used.notification : n if n.notification_type == "FORECASTED"]) == 1
    error_message = "A forecast notice is missing."
  }
}
run "refuses_a_wrong_account" {
  command = plan
  variables {
    account_id = "my-account"
  }
  expect_failures = [var.account_id]
}
