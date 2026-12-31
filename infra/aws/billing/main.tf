# Applied first, alone, and only after the owner's yes. It creates two budgets that send mail, and nothing that runs.
# Budgets of this kind are free. They report late, up to a day or so, and they stop nothing.
terraform {
  required_version = "~> 1.17"
  required_providers {
    aws = { source = "hashicorp/aws", version = "6.75.0" }
  }
}

variable "account_id" {
  description = "The account the owner chose. Any other is refused."
  type        = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Give the 12-digit account number."
  }
}
variable "owner_email" {
  type      = string
  sensitive = true
  validation {
    condition     = can(regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$", var.owner_email))
    error_message = "Give one address."
  }
}

provider "aws" {
  region              = "us-east-1" # Budgets has no region. This is where AWS answers for it.
  allowed_account_ids = [var.account_id]
}

# What is really charged, after credits. Anything above nothing sends mail.
resource "aws_budgets_budget" "charged" {
  name         = "vow-any-real-charge"
  budget_type  = "COST"
  limit_amount = "1"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_types {
    include_credit = true
    include_refund = true
  }
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 0.01
    threshold_type             = "ABSOLUTE_VALUE"
    notification_type          = "ACTUAL"
    subscriber_email_addresses = [var.owner_email]
  }
}

# What it would cost without credits. Credits can hide a mistake until they run out; this does not.
resource "aws_budgets_budget" "used" {
  name         = "vow-usage-before-credits"
  budget_type  = "COST"
  limit_amount = "10"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  cost_types {
    include_credit = false
    include_refund = false
  }
  dynamic "notification" {
    for_each = [2, 5, 10]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "ABSOLUTE_VALUE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.owner_email]
    }
  }
  # AWS needs about five weeks of history before it forecasts, so this one is quiet at first.
  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 5
    threshold_type             = "ABSOLUTE_VALUE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.owner_email]
  }
}
