# Surface on ECS Fargate

Status on November 27, 2026. The standalone image ran locally behind a load balancer with up to four replicas. The Linux/arm64 release image ran as UID 1000, returned ready against shared Redis and returned HTTP 400 for malformed intake. The matching Fargate template passed cfn-lint. AWS deployment is **prepared only**, per the project owner's instruction. CloudWatch metrics, the dashboard and AWS cost per job still need verification in an account.

## Dependencies and cost boundary

Use two public subnets in different AZs for the ALB and private subnets with existing outbound HTTPS for the tasks. Supply an ACM certificate in the deployment region, a matching DNS name and a researcher IPv4 CIDR. The default listener denies access. A source-IP rule admits the researcher and a path rule exposes the signed Inngest handler. Treat this as a restricted research demonstration. There is no patient account or tenant isolation.

Supply a dedicated, persistent Upstash-compatible Redis REST database supporting EVAL, sets, sorted sets and multi-key commands in one logical database. Disable eviction and configure backups. The stack consumes an existing Secrets Manager JSON secret encrypted under the AWS-managed key, with fields XAI_API_KEY, KV_REST_API_URL, KV_REST_API_TOKEN, INNGEST_EVENT_KEY and INNGEST_SIGNING_KEY. Supply real credential values through Secrets Manager. The execution role can read that one secret. A customer-managed KMS key requires a corresponding decrypt grant. Secret rotation requires a fresh ECS deployment.

Steady state uses two 0.5-vCPU, 1-GiB tasks, one ALB, seven days of logs and a daily Watcher cron. A rolling deployment can briefly run three tasks. The stack creates no NAT gateway. Budget for Fargate, ALB hours/LCUs, ECR, CloudWatch metrics/logs/dashboard, outbound networking, shared Redis, Inngest and model usage. These capacity limits do not cap the bill. Agree an account budget, notification threshold and deletion time before executing any cloud commands.

## Build and release after separate authorization

The host-side deployment commands below are a runbook. Use a shell with AWS CLI v2, Docker buildx, an explicit AWS profile/region, a dedicated ECR repository name and the parameters below. The runtime platform is Linux/arm64. All replicas use the same built image and its build-time Server Action key.

```sh
export AWS_PROFILE=your-profile AWS_REGION=your-region
export SURFACE_REPO=surface-portfolio
account=$(aws sts get-caller-identity --query Account --output text)
registry="$account.dkr.ecr.$AWS_REGION.amazonaws.com"
tag=$(git rev-parse HEAD)
aws ecr create-repository --repository-name "$SURFACE_REPO" --image-tag-mutability IMMUTABLE --image-scanning-configuration scanOnPush=true
aws ecr get-login-password | docker login --username AWS --password-stdin "$registry"
docker buildx build --platform linux/arm64 --provenance=false -t "$registry/$SURFACE_REPO:$tag" --push .
digest=$(aws ecr describe-images --repository-name "$SURFACE_REPO" --image-ids imageTag="$tag" --query 'imageDetails[0].imageDigest' --output text)
aws cloudformation deploy --stack-name surface-portfolio --template-file infra/ecs.yaml --capabilities CAPABILITY_IAM \
  --parameter-overrides Vpc="$SURFACE_VPC" PublicSubnets="$SURFACE_PUBLIC_SUBNETS" TaskSubnets="$SURFACE_PRIVATE_SUBNETS" \
  CertificateArn="$SURFACE_CERTIFICATE" HostName="$SURFACE_HOST" ResearcherCidr="$SURFACE_RESEARCHER_CIDR" \
  Image="$registry/$SURFACE_REPO@$digest" SecretArn="$SURFACE_SECRET_ARN"
aws cloudformation describe-stacks --stack-name surface-portfolio --query 'Stacks[0].Outputs'
```

Subnet parameters take comma-separated subnet IDs. Create an alias or CNAME for the certificate hostname to the AlbDns output. From the researcher network, confirm HTTPS /api/health returns 200 and both targets are healthy. Sync https://YOUR-HOST/api/inngest in the matching Inngest Cloud environment. Verify evidence-pipeline, vus-watcher and job-deadlines are registered. Upload the public VCF in the UI, verify the saved brief and watchlist, and check the CloudWatch dashboard. The seven-day EMF logs carry a hashed run ID as a log field. Use an isolated AWS account or region for this dashboard because Surface metrics use one namespace. The health probe reads Redis and shared-storage failure returns 503.

## Smoke test

`scripts/aws/smoke-test.sh` turns the checks above into one procedure. `preflight` is local only
(cfn-lint, arm64 build, non-root UID). `budget` creates a monthly AWS cost budget with a 50% alert
(default $10). `smoke` checks `/api/health` and two healthy ALB targets, submits the public KCNQ1
allele, stops one ECS task mid-job, and records job completion and task-replacement time to JSON.
`teardown` deletes the stack and ECR repository. `budget` and `teardown` refuse to run unless
`SURFACE_CONFIRM_SPEND=yes`. Rough steady-state cost from published us-east-1 rates (verify before
deploying): two 0.5 vCPU / 1 GiB ARM64 tasks ≈ $0.04/hour plus the ALB ≈ $0.023/hour before LCUs,
so a two-hour smoke test is well under $1 of AWS before model usage. None of this has been run.

## Teardown

Pause the Inngest schedule/app and remove its sync registration. Remove the demonstration DNS alias. Delete the dedicated CloudFormation stack and wait for deletion. Its service, ALB, log group and dashboard belong to that stack. Export any evidence required before deletion.

```sh
aws cloudformation delete-stack --stack-name surface-portfolio
aws cloudformation wait stack-delete-complete --stack-name surface-portfolio
aws ecr batch-delete-image --repository-name "$SURFACE_REPO" --image-ids imageTag="$tag"
aws ecr delete-repository --repository-name "$SURFACE_REPO"
docker logout "$registry"
```

The ECR commands assume a repository created for this release. Inventory any additional images before separately deleting them. The supplied database, secret, certificate, DNS zone, VPC, billing alerts and third-party subscriptions have independent lifecycles. Retire dedicated resources after confirming ownership and retention requirements.
