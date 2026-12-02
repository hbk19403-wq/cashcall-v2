#!/usr/bin/env bash
# CashCall v2 — Zero-Local-Install AWS Isolation Vault Bootstrap (Run in AWS CloudShell)
# Mirrors infra/terraform/main.tf 1:1 without needing brew, awscli, or terraform installed locally.
# Idempotent: safe to re-run; prints the exact Vercel env vars at the end.

set -euo pipefail

ENV_NAME="${CASHCALL_ENV:-prod}"
AWS_REGION="${AWS_REGION:-us-east-1}"
ACCOUNT_ID="$(aws sts get-caller-identity --query Account --output text)"
BUCKET_NAME="${AWS_S3_VAULT_BUCKET:-cashcall-vault-${ENV_NAME}-${ACCOUNT_ID}}"
KMS_ALIAS="alias/cashcall-${ENV_NAME}-tenant-master"
ROLE_NAME="cashcall-${ENV_NAME}-sts-tenant-broker"

echo "==> Account: ${ACCOUNT_ID} | Region: ${AWS_REGION} | Env: ${ENV_NAME}"

# 1. Master AWS KMS CMK (with automatic annual rotation)
EXISTING_KEY_ARN="$(aws kms describe-key --region "${AWS_REGION}" --key-id "${KMS_ALIAS}" --query 'KeyMetadata.Arn' --output text 2>/dev/null || true)"
if [[ -n "${EXISTING_KEY_ARN}" && "${EXISTING_KEY_ARN}" != "None" ]]; then
  KMS_ARN="${EXISTING_KEY_ARN}"
  echo "==> Reusing existing KMS CMK: ${KMS_ARN}"
else
  KEY_ID="$(aws kms create-key \
    --region "${AWS_REGION}" \
    --description "CashCall v2 Master CMK for Per-Tenant DEK Envelope Encryption (${ENV_NAME})" \
    --tags TagKey=Service,TagValue=cashcall-v2 TagKey=Environment,TagValue="${ENV_NAME}" TagKey=Compliance,TagValue=SOC2-Type-II \
    --query 'KeyMetadata.KeyId' --output text)"
  aws kms enable-key-rotation --region "${AWS_REGION}" --key-id "${KEY_ID}"
  aws kms create-alias --region "${AWS_REGION}" --alias-name "${KMS_ALIAS}" --target-key-id "${KEY_ID}"
  KMS_ARN="$(aws kms describe-key --region "${AWS_REGION}" --key-id "${KEY_ID}" --query 'KeyMetadata.Arn' --output text)"
  echo "==> Created KMS CMK: ${KMS_ARN}"
fi

# 2. Private S3 Vault (BlockPublicAccess=ALL + SSE-KMS + Bucket Keys + 7d PLG audit lifecycle purge)
if ! aws s3api head-bucket --bucket "${BUCKET_NAME}" 2>/dev/null; then
  if [[ "${AWS_REGION}" == "us-east-1" ]]; then
    aws s3api create-bucket --bucket "${BUCKET_NAME}" --region "${AWS_REGION}"
  else
    aws s3api create-bucket --bucket "${BUCKET_NAME}" --region "${AWS_REGION}" \
      --create-bucket-configuration LocationConstraint="${AWS_REGION}"
  fi
fi

aws s3api put-public-access-block --bucket "${BUCKET_NAME}" \
  --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true

aws s3api put-bucket-encryption --bucket "${BUCKET_NAME}" \
  --server-side-encryption-configuration "{\"Rules\":[{\"ApplyServerSideEncryptionByDefault\":{\"SSEAlgorithm\":\"aws:kms\",\"KMSMasterKeyID\":\"${KMS_ARN}\"},\"BucketKeyEnabled\":true}]}"

aws s3api put-bucket-lifecycle-configuration --bucket "${BUCKET_NAME}" \
  --lifecycle-configuration '{"Rules":[{"ID":"purge-plg-overcharge-audits-7d","Status":"Enabled","Filter":{"Prefix":"plg-audits/"},"Expiration":{"Days":7}}]}'

echo "==> Private S3 Vault hardened: ${BUCKET_NAME}"

# 3. 900s STS Tenant Broker IAM Role
TRUST_POLICY="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"AWS\":\"arn:aws:iam::${ACCOUNT_ID}:root\"},\"Action\":\"sts:AssumeRole\"}]}"
ROLE_ARN="$(aws iam get-role --role-name "${ROLE_NAME}" --query 'Role.Arn' --output text 2>/dev/null || true)"
if [[ -z "${ROLE_ARN}" || "${ROLE_ARN}" == "None" ]]; then
  ROLE_ARN="$(aws iam create-role \
    --role-name "${ROLE_NAME}" \
    --assume-role-policy-document "${TRUST_POLICY}" \
    --max-session-duration 3600 \
    --query 'Role.Arn' --output text)"
fi

INLINE_POLICY="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Action\":[\"s3:GetObject\",\"s3:PutObject\",\"s3:DeleteObject\",\"s3:ListBucket\"],\"Resource\":[\"arn:aws:s3:::${BUCKET_NAME}\",\"arn:aws:s3:::${BUCKET_NAME}/*\"]},{\"Effect\":\"Allow\",\"Action\":[\"kms:GenerateDataKey\",\"kms:Decrypt\",\"kms:DescribeKey\"],\"Resource\":[\"${KMS_ARN}\"]}]}"
aws iam put-role-policy --role-name "${ROLE_NAME}" --policy-name "cashcall-vault-kms-scope" --policy-document "${INLINE_POLICY}"

echo ""
echo "========================================================================"
echo "CashCall v2 AWS Isolation Vault Ready — Paste these into Vercel:"
echo "AWS_REGION=${AWS_REGION}"
echo "AWS_S3_VAULT_BUCKET=${BUCKET_NAME}"
echo "AWS_KMS_MASTER_KEY_ARN=${KMS_ARN}"
echo "AWS_STS_TENANT_BROKER_ROLE_ARN=${ROLE_ARN}"
echo "========================================================================"
