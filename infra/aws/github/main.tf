# Lets one approved GitHub job borrow a short-lived AWS sign-in. No key is stored anywhere. Not applied; needs the repository first.
terraform {
  required_version = "~> 1.17"
  required_providers {
    aws = { source = "hashicorp/aws", version = "6.75.0" }
  }
}
variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Give the 12-digit account number."
  }
}
variable "subject" {
  description = "Exactly what GitHub says about the job, with the owner and repository ids. For this repository: repo:Pprathmesh24@136512949/vow-cognizant-hackathon@1514508319:environment:aws-ops"
  type        = string
  validation {
    condition     = can(regex("^repo:[A-Za-z0-9_.-]+(@[0-9]+)?/[A-Za-z0-9_.-]+(@[0-9]+)?:environment:aws-ops$", var.subject))
    error_message = "Name one repository and the environment aws-ops. No wildcards."
  }
}
provider "aws" {
  region              = "eu-west-2"
  allowed_account_ids = [var.account_id]
}
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}
resource "aws_iam_role" "run" {
  name                 = "vow-ops-github"
  max_session_duration = 3600
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect    = "Allow", Action = "sts:AssumeRoleWithWebIdentity", Principal = { Federated = aws_iam_openid_connect_provider.github.arn },
    Condition = { StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com", "token.actions.githubusercontent.com:sub" = var.subject } }
  }] })
}
# It can hand over one batch, start the one function and read the answer. It cannot create, change or delete anything.
resource "aws_iam_role_policy" "run" {
  name = "one-batch"
  role = aws_iam_role.run.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "s3:PutObject", Resource = "arn:aws:s3:::vow-ops-${var.account_id}/inbox/*" },
    { Effect = "Allow", Action = "s3:GetObject", Resource = "arn:aws:s3:::vow-ops-${var.account_id}/results/*" },
    { Effect = "Allow", Action = "lambda:InvokeFunction", Resource = "arn:aws:lambda:eu-west-2:${var.account_id}:function:vow-ops-analyse" },
  ] })
}
output "role" { value = aws_iam_role.run.arn }
