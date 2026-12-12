# Independent AWS storage baseline — plan only

Region: us-east-1, selected by the owner. The same Terraform root is intended to be
copied into two separate **private** operator working directories, for different AWS
accounts, with independent IAM identities, Terraform state backends and keys. Do not
share admin credentials, remote state, Terraform workspaces, roles or application
origins as the isolation boundary. Never commit accounts, credentials, state or DUA
materials. The template does not create accounts or establish eligibility for BDSP.

This first root creates only account-bound, private, versioned SSE-KMS S3 storage.
It denies outside-account principals and insecure transport; it grants no lab job,
commercial-to-research, research-to-commercial, service or replication access.
Provider account allowlisting and a precondition require actual distinct account IDs.
Key and bucket destruction is blocked by Terraform lifecycle settings.
AWS administrators can still change policies; actual controls require organizational
SCPs, credential governance, separate trust boundaries and external verification.
The template is not complete isolation and does not establish durable disaster recovery.

## Deployment gate
No credentials/configuration are supplied, no provider has been initialized, no
plan/apply has been executed. Terraform is not installed in the development runner.
Do NOT apply until an authorized AWS operator has:
- created the independently governed accounts and approved budget, legal/data-use
  status, IAM Identity Center and separate identities; verified STS account identities
  and no cross-account assumption routes;
- created distinct protected state backends, reviewed provider locks and outputs,
  installed Terraform and validated/plan-reviewed each root in private working dirs;
- built private VPCs, isolated compute and workload roles, egress restrictions and
  data-bound authorization. No BDSP access credential until separately approved;
- configured AWS Organizations/SCPs as appropriate, CloudTrail/CloudWatch/GuardDuty,
  independent on-call routing, separate durable encrypted backup and restore practice;
- verified bucket and KMS policies, denial of direct cross-account access and of
  assumption of foreign workload roles; reviewed same-account administrator paths;
- reviewed cost and retention (versioning consumes storage; KMS requests cost money).
  Obtain approval before applying any cost-incurring plan.

Provider reference: https://registry.terraform.io/providers/hashicorp/aws/latest/docs
S3 SSE-KMS: https://registry.terraform.io/providers/hashicorp/aws/latest/docs/resources/s3_bucket_server_side_encryption_configuration

Compute, ingress, ECS, RDS PostgreSQL, OIDC, monitoring and backup stacks remain
future work. Do not connect either account to the public Pages site before the
environment-specific release and governance gates pass.
