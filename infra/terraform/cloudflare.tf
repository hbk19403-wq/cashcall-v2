# CashCall v2 — Cloudflare Wildcard Subdomain TLS & WAF Rate-Limiting Rules
# Protects *.app.cashcall.io, cashcall.io, and ops.cashcall.io (isolated Zero Trust admin plane).

variable "cloudflare_zone_id" {
  type        = string
  description = "Cloudflare DNS Zone ID for cashcall.io"
  default     = "replace_with_zone_id"
}

locals {
  waf_rate_limit_rules = {
    auth_login_bruteforce = {
      path_prefix          = "/api/auth/"
      requests_per_minute  = 20
      mitigation_timeout_s = 600
    }
    plg_audit_abuse = {
      path_prefix          = "/api/plg/"
      requests_per_minute  = 10
      mitigation_timeout_s = 900
    }
    ops_control_plane_zero_trust = {
      host                 = "ops.cashcall.io"
      require_mfa_access   = true
      allowed_identity_grp = "cashcall-super-admins"
    }
  }
}

output "wildcard_app_domain" {
  value = "*.app.cashcall.io"
}

output "ops_admin_domain" {
  value = "ops.cashcall.io"
}
