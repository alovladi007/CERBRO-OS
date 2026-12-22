# One independent root deployment per AWS account. Do NOT use Terraform workspaces
# with one shared privileged identity or state file as a security boundary.
terraform {
  required_version = ">= 1.5"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
variable "plane" {
  type = string
  validation {
    condition     = contains(["research", "commercial"], var.plane)
    error_message = "Select research or commercial."
  }
}
variable "research_account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.research_account_id))
    error_message = "Supply the actual approved research account ID."
  }
}
variable "commercial_account_id" {
  type = string
  validation {
    condition     = can(regex("^[0-9]{12}$", var.commercial_account_id))
    error_message = "Supply the actual approved commercial account ID."
  }
}
locals {
  account_id = var.plane == "research" ? var.research_account_id : var.commercial_account_id
  region     = "us-east-1"
  namespace  = "cerbro-${var.plane}-${local.account_id}"
}
provider "aws" {
  region              = local.region
  allowed_account_ids = [local.account_id]
  default_tags {
    tags = { Project = "CERBRO-OS", Plane = var.plane, ManagedBy = "Terraform" }
  }
}
data "aws_caller_identity" "current" {}
resource "aws_kms_key" "storage" {
  description             = "CERBRO-OS ${var.plane} storage; no cross-account grant"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  lifecycle {
    prevent_destroy = true
    precondition {
      condition     = var.research_account_id != var.commercial_account_id && data.aws_caller_identity.current.account_id == local.account_id
      error_message = "The approved accounts must be different and the caller must belong to the selected account."
    }
  }
}
resource "aws_s3_bucket" "science" {
  bucket        = "${local.namespace}-science"
  force_destroy = false
  lifecycle {
    prevent_destroy = true
  }
}
resource "aws_s3_bucket_public_access_block" "science" {
  bucket                  = aws_s3_bucket.science.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_ownership_controls" "science" {
  bucket = aws_s3_bucket.science.id
  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}
resource "aws_s3_bucket_versioning" "science" {
  bucket = aws_s3_bucket.science.id
  versioning_configuration {
    status = "Enabled"
  }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "science" {
  bucket = aws_s3_bucket.science.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.storage.arn
    }
    bucket_key_enabled = true
  }
}
# Deny external account principals and non-TLS access. This baseline creates no
# data access roles, service integrations, cross-account trust or replication.
# Future AWS service-principal exceptions need separately reviewed policies.
resource "aws_s3_bucket_policy" "science" {
  bucket = aws_s3_bucket.science.id
  depends_on = [aws_s3_bucket_public_access_block.science]
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.science.arn, "${aws_s3_bucket.science.arn}/*"]
        Condition = { Bool = { "aws:SecureTransport" = "false" } }
      },
      {
        Sid       = "DenyOtherAccounts"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource  = [aws_s3_bucket.science.arn, "${aws_s3_bucket.science.arn}/*"]
        Condition = { StringNotEquals = { "aws:PrincipalAccount" = local.account_id } }
      },
      {
        Sid       = "DenyExplicitNonKmsEncryption"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.science.arn}/*"
        Condition = {
          Null            = { "s3:x-amz-server-side-encryption" = "false" }
          StringNotEquals = { "s3:x-amz-server-side-encryption" = "aws:kms" }
        }
      },
      {
        Sid       = "DenyExplicitWrongKmsKey"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.science.arn}/*"
        Condition = {
          Null            = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = "false" }
          StringNotEquals = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = aws_kms_key.storage.arn }
        }
      },
      {
        Sid       = "DenyExplicitKmsWithoutKey"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.science.arn}/*"
        Condition = {
          StringEquals = { "s3:x-amz-server-side-encryption" = "aws:kms" }
          Null         = { "s3:x-amz-server-side-encryption-aws-kms-key-id" = "true" }
        }
      },
      {
        Sid       = "DenyCustomerProvidedEncryption"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:PutObject"
        Resource  = "${aws_s3_bucket.science.arn}/*"
        Condition = { Null = { "s3:x-amz-server-side-encryption-customer-algorithm" = "false" } }
      }
    ]
  })
}
output "science_bucket" {
  value = aws_s3_bucket.science.id
}
output "storage_key_arn" {
  value = aws_kms_key.storage.arn
}
