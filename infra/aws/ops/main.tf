# Optional. Off unless enabled = true. One private bucket and one small function that a person starts by hand.
# No server, network, load balancer, database or public address. Removing all of it changes nothing for any wedding.
terraform {
  required_version = "~> 1.17"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "6.75.0" }
    archive = { source = "hashicorp/archive", version = "~> 2.7" }
  }
}

locals {
  limits = jsondecode(file("${path.module}/../limits.json"))
  on     = var.enabled ? 1 : 0
  name   = "vow-ops"
  code   = { "index.mjs" = "${path.module}/lambda/index.mjs", "allow.mjs" = "${path.module}/../../../packages/ops/allow.mjs", "analyse.mjs" = "${path.module}/../../../packages/ops/analyse.mjs", "work.mjs" = "${path.module}/../../../packages/ops/work.mjs" }
}

variable "account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.account_id))
    error_message = "Give the 12-digit account number."
  }
}
variable "enabled" {
  description = "Nothing exists until this is true."
  type        = bool
  default     = false
}
variable "paused" {
  description = "Keeps everything but lets nothing run."
  type        = bool
  default     = false
}
variable "daily_schedule" {
  description = "Creates a timer, still switched off. Turning it on is a separate step."
  type        = bool
  default     = false
}
variable "started_on" {
  type    = string
  default = "2026-12-31"
}
variable "cutoff" {
  description = "After this day the function stops and its permissions end."
  type        = string
  default     = "2027-01-15"
  validation {
    condition     = can(formatdate("YYYY-MM-DD", "${var.cutoff}T00:00:00Z")) && timecmp("${var.cutoff}T00:00:00Z", timeadd("${var.started_on}T00:00:00Z", "${local.limits.longest_life_days * 24}h")) <= 0
    error_message = "The end date must be a day no more than three weeks after the start."
  }
}
variable "reserve_concurrency" {
  description = "One copy at a time. New accounts may be too small to allow it; then leave it off, as nothing starts the function but a person."
  type        = bool
  default     = false
}

provider "aws" {
  region              = local.limits.region
  allowed_account_ids = [var.account_id]
  default_tags { tags = { project = "vow-ops", managed_by = "terraform", ends = var.cutoff } }
}

resource "aws_s3_bucket" "ops" {
  count         = local.on
  bucket        = "${local.name}-${var.account_id}"
  force_destroy = true # synthetic results only, so taking it down is one step
}
resource "aws_s3_bucket_public_access_block" "ops" {
  count                   = local.on
  bucket                  = aws_s3_bucket.ops[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_server_side_encryption_configuration" "ops" {
  count  = local.on
  bucket = aws_s3_bucket.ops[0].id
  rule {
    apply_server_side_encryption_by_default { sse_algorithm = "AES256" }
  }
}
resource "aws_s3_bucket_lifecycle_configuration" "ops" {
  count  = local.on
  bucket = aws_s3_bucket.ops[0].id
  rule {
    id     = "everything-expires"
    status = "Enabled"
    filter {}
    expiration { days = local.limits.object_days }
    abort_incomplete_multipart_upload { days_after_initiation = 1 }
  }
}

data "archive_file" "code" {
  count       = local.on
  type        = "zip"
  output_path = "${path.module}/.build/ops.zip"
  dynamic "source" {
    for_each = local.code
    content {
      filename = source.key
      content  = file(source.value)
    }
  }
}
resource "aws_cloudwatch_log_group" "ops" {
  count             = local.on
  name              = "/aws/lambda/${local.name}-analyse"
  retention_in_days = local.limits.log_days
}
resource "aws_iam_role" "ops" {
  count = local.on
  name  = "${local.name}-analyse"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" }, Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } } }] })
}
locals {
  arn  = "arn:aws:s3:::${local.name}-${var.account_id}"
  ends = { DateLessThan = { "aws:CurrentTime" = "${var.cutoff}T00:00:00Z" } }
  may = [
    { Effect = "Allow", Action = "s3:GetObject", Resource = "${local.arn}/inbox/*", Condition = local.ends },
    { Effect = "Allow", Action = "s3:PutObject", Resource = ["${local.arn}/claims/*", "${local.arn}/results/*"], Condition = local.ends },
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "arn:aws:logs:${local.limits.region}:${var.account_id}:log-group:/aws/lambda/${local.name}-analyse:*", Condition = local.ends },
  ]
}
resource "aws_iam_role_policy" "ops" {
  count  = local.on
  name   = "one-bucket-one-log"
  role   = aws_iam_role.ops[0].id
  policy = jsonencode({ Version = "2012-10-17", Statement = local.may })
}
resource "aws_lambda_function" "ops" {
  count                          = local.on
  function_name                  = "${local.name}-analyse"
  role                           = aws_iam_role.ops[0].arn
  runtime                        = "nodejs24.x"
  architectures                  = ["arm64"]
  handler                        = "index.handler"
  filename                       = data.archive_file.code[0].output_path
  source_code_hash               = data.archive_file.code[0].output_base64sha256
  memory_size                    = local.limits.memory_mb
  timeout                        = local.limits.timeout_seconds
  reserved_concurrent_executions = var.paused ? 0 : var.reserve_concurrency ? 1 : -1
  environment { variables = { BUCKET = aws_s3_bucket.ops[0].id, MAX_BYTES = local.limits.max_batch_bytes, PER_DAY = local.limits.batches_per_day, CUTOFF = var.cutoff, PAUSED = var.paused } }
  depends_on = [aws_cloudwatch_log_group.ops, aws_iam_role_policy.ops]
}
# If something asks for it in the background, a failure is not tried again.
resource "aws_lambda_function_event_invoke_config" "ops" {
  count                        = local.on
  function_name                = aws_lambda_function.ops[0].function_name
  maximum_retry_attempts       = 0
  maximum_event_age_in_seconds = 60
}

# Two alarms to look at. They send nothing and start nothing.
resource "aws_cloudwatch_metric_alarm" "ops" {
  for_each            = var.enabled ? { errors = { namespace = "AWS/Lambda", metric = "Errors", dimensions = { FunctionName = "${local.name}-analyse" } }, incidents = { namespace = "VowOps", metric = "Incidents", dimensions = {} } } : {}
  alarm_name          = "${local.name}-${each.key}"
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  dimensions          = each.value.dimensions
  statistic           = "Sum"
  period              = 3600
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
}

resource "aws_iam_role" "timer" {
  count              = var.enabled && var.daily_schedule ? 1 : 0
  name               = "${local.name}-timer"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "scheduler.amazonaws.com" }, Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } } }] })
}
resource "aws_iam_role_policy" "timer" {
  count  = var.enabled && var.daily_schedule ? 1 : 0
  name   = "one-function"
  role   = aws_iam_role.timer[0].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "lambda:InvokeFunction", Resource = aws_lambda_function.ops[0].arn }] })
}
resource "aws_scheduler_schedule" "daily" {
  count                        = var.enabled && var.daily_schedule ? 1 : 0
  name                         = "${local.name}-daily"
  state                        = "DISABLED"
  schedule_expression          = "rate(1 day)"
  end_date                     = "${var.cutoff}T00:00:00Z"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = aws_lambda_function.ops[0].arn
    role_arn = aws_iam_role.timer[0].arn
    input    = jsonencode({ key = "inbox/daily.json" })
    retry_policy {
      maximum_retry_attempts       = 0
      maximum_event_age_in_seconds = 60
    }
  }
}

output "bucket" { value = one(aws_s3_bucket.ops[*].id) }
output "function" { value = one(aws_lambda_function.ops[*].function_name) }
