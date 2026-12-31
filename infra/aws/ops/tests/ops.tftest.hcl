mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::123456789012:role/mock" }
  }
  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:eu-west-2:123456789012:function:mock" }
  }
}
variables {
  account_id = "123456789012"
}
run "nothing_exists_by_default" {
  command = apply
  assert {
    condition     = length(aws_s3_bucket.ops) + length(aws_lambda_function.ops) + length(aws_iam_role.ops) + length(aws_cloudwatch_log_group.ops) + length(aws_cloudwatch_metric_alarm.ops) + length(aws_scheduler_schedule.daily) + length(aws_iam_role.timer) == 0
    error_message = "Something would be created while it is off."
  }
}
run "small_private_and_dated_when_on" {
  command = apply
  variables {
    enabled = true
  }
  assert {
    condition     = alltrue([aws_s3_bucket_public_access_block.ops[0].block_public_acls, aws_s3_bucket_public_access_block.ops[0].block_public_policy, aws_s3_bucket_public_access_block.ops[0].ignore_public_acls, aws_s3_bucket_public_access_block.ops[0].restrict_public_buckets])
    error_message = "The bucket could become public."
  }
  assert {
    condition     = aws_lambda_function.ops[0].timeout <= 10 && aws_lambda_function.ops[0].memory_size == 128 && aws_lambda_function_event_invoke_config.ops[0].maximum_retry_attempts == 0
    error_message = "The function is bigger, slower or more persistent than agreed."
  }
  assert {
    condition     = aws_cloudwatch_log_group.ops[0].retention_in_days == 3 && aws_s3_bucket_lifecycle_configuration.ops[0].rule[0].expiration[0].days == 7
    error_message = "Logs or files are kept too long."
  }
  assert {
    condition     = alltrue([for s in jsondecode(aws_iam_role_policy.ops[0].policy).Statement : s.Condition.DateLessThan["aws:CurrentTime"] == "2027-01-15T00:00:00Z" && !strcontains(jsonencode(s.Action), "*") && alltrue([for r in flatten([s.Resource]) : strcontains(r, "vow-ops")])])
    error_message = "A permission has no end date, or reaches outside this project."
  }
  assert {
    condition     = length(aws_scheduler_schedule.daily) == 0 && alltrue([for a in aws_cloudwatch_metric_alarm.ops : a.alarm_actions == null || length(coalesce(a.alarm_actions, [])) == 0])
    error_message = "Something would run or send by itself."
  }
}
run "a_timer_is_created_switched_off" {
  command = apply
  variables {
    enabled        = true
    daily_schedule = true
  }
  assert {
    condition     = aws_scheduler_schedule.daily[0].state == "DISABLED" && aws_scheduler_schedule.daily[0].target[0].retry_policy[0].maximum_retry_attempts == 0
    error_message = "The timer must start switched off, with no retries."
  }
}
run "paused_means_nothing_can_start" {
  command = apply
  variables {
    enabled = true
    paused  = true
  }
  assert {
    condition     = aws_lambda_function.ops[0].reserved_concurrent_executions == 0 && aws_lambda_function.ops[0].environment[0].variables.PAUSED == "true"
    error_message = "Pausing would not stop it."
  }
}
run "off_again_removes_everything" {
  command = apply
  assert {
    condition     = output.bucket == null && output.function == null
    error_message = "Turning it off leaves something behind."
  }
}
run "refuses_a_far_end_date" {
  command = plan
  variables {
    cutoff = "2027-06-01"
  }
  expect_failures = [var.cutoff]
}
