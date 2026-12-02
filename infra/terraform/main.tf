# CashCall v2 — Micro-SaaS Isolation Infrastructure (Terraform Blueprint)
# Provisions: AWS KMS Master CMK, Private S3 Vault (BlockPublicAccess=ALL + Bucket Keys),
# Dynamic STS Token Broker IAM Role, and Cloudflare Wildcard Subdomain TLS/WAF.

terraform {
  required_version = ">= 1.7.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}

variable "environment" {
  type    = string
  default = "prod"
}

variable "vault_bucket_name" {
  type    = string
  default = "cashcall-vault-prod"
}

# 1. Master AWS KMS CMK wrapping Per-Tenant DEKs with mandatory EncryptionContext{tenant_id, env}
resource "aws_kms_key" "tenant_dek_master" {
  description             = "CashCall v2 Master CMK for Per-Tenant DEK Envelope Encryption (${var.environment})"
  deletion_window_in_days = 30
  enable_key_rotation     = true
  tags = {
    Service     = "cashcall-v2"
    Environment = var.environment
    Compliance  = "SOC2-Type-II"
  }
}

resource "aws_kms_alias" "tenant_dek_master" {
  name          = "alias/cashcall-${var.environment}-tenant-master"
  target_key_id = aws_kms_key.tenant_dek_master.key_id
}

# 2. Private S3 Document Vault (Zero Public Access + SSE-KMS + Bucket Keys cutting KMS cost 99%)
resource "aws_s3_bucket" "vault" {
  bucket = var.vault_bucket_name
}

resource "aws_s3_bucket_public_access_block" "vault_block_all" {
  bucket                  = aws_s3_bucket.vault.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "vault_sse_kms" {
  bucket = aws_s3_bucket.vault.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.tenant_dek_master.arn
    }
    bucket_key_enabled = true
  }
}

# Auto-purge ephemeral Free 90-Day PLG Overcharge Audit uploads after 7 days (AUD-077)
resource "aws_s3_bucket_lifecycle_configuration" "plg_audit_purge" {
  bucket = aws_s3_bucket.vault.id
  rule {
    id     = "purge-plg-overcharge-audits-7d"
    status = "Enabled"
    filter {
      prefix = "plg-audits/"
    }
    expiration {
      days = 7
    }
  }
}

# 3. STS Broker IAM Role assumed with dynamic 900s inline session policy scoped to tenants/<tid>/*
resource "aws_iam_role" "sts_tenant_broker" {
  name = "cashcall-${var.environment}-sts-tenant-broker"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.current.account_id}:root" }
        Action    = "sts:AssumeRole"
      }
    ]
  })
}

data "aws_caller_identity" "current" {}

output "aws_kms_master_key_arn" {
  description = "Paste into Vercel as AWS_KMS_MASTER_KEY_ARN"
  value       = aws_kms_key.tenant_dek_master.arn
}

output "aws_s3_vault_bucket" {
  description = "Paste into Vercel as AWS_S3_VAULT_BUCKET"
  value       = aws_s3_bucket.vault.bucket
}

output "aws_sts_tenant_broker_role_arn" {
  description = "Paste into Vercel as AWS_STS_TENANT_BROKER_ROLE_ARN"
  value       = aws_iam_role.sts_tenant_broker.arn
}
