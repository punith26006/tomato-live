# Deployment runbook

## Current deployment

The owner provisioned the primary Mumbai configuration below and retained Elastic IPv4 `15.252.32.182`. AWS shows the instance in Standard CPU credit mode, one encrypted 40 GiB EBS root volume and public HTTP/HTTPS with SSH restricted to the operator. Ubuntu 24.04 ARM64 runs PostgreSQL, Redis, Caddy, one API and two workers. The deployment checkout is `ac2d703` in `~/tomato-live` and the unchanged application image was built from `8c78cd9`. Use the existing owner-only `.env.production`. [Public readiness](https://15.252.32.182/health/ready) · [Live audit](LIVE_VERIFICATION.md)

The Billing console confirmed Free Plan and showed `$100.00` estimated remaining on December 25. The active promotional credit expiry is December 25, 2027. The earlier plan end date, June 25, 2027, comes first. Each is after the required January 31 window. Estimates update approximately daily.

## Historical decision and approval gate

**December 25 preflight.** The signed-in Free Tier and Console Home views showed **$100 remaining** and a **June 25, 2027** Free Plan end date. Both the Mumbai EC2 service link and launch preview redirected to **Complete your account setup** during the morning preflight. The owner resolved account access and provisioned the configuration above. [AWS account activation](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html)

**Approved topology** · One Ubuntu 24.04 ARM64 `t4g.small` in Mumbai (`ap-south-1`), **Standard** CPU credits, one encrypted **40 GiB gp3** root disk at baseline 3,000 IOPS / 125 MiB/s, and one public Elastic IPv4. Any new infrastructure requires separate user approval and a current cost check.

**This is a 2 GiB deployment.** Native ARM64 production images passed CI and the public workload completed with two workers. Standard mode limits CPU when credits run down and avoids Unlimited surplus-credit charges. Use the measured baseline and check CloudWatch before an extended load test. [Live workload](BENCHMARKS.md#december-25-public-https-baseline)

### Mumbai forecast for December 25 through January 31

December 25 catalog checks reproduced all four AWS rates below. Recurring compute, storage and IPv4 cost about **$0.51 per day**. The full-window **$34.40** forecast leaves **$65.60** of the $100 displayed. ₹0 out-of-pocket depends on the account allowing and covering the exact resources under the Free Plan.

The conservative window is Dec 25 00:00 through Feb 1 00:00 IST, **38 days / 912 hours**. December 24 catalog checks confirmed `t4g.small` Linux at $0.01120/h, gp3 at $0.0912/GiB-month, standard snapshots at $0.05/GiB-month and one IPv4 at $0.005/h. One VM costs **$10.21** in compute, **$4.62** for 40 GiB, and **$4.56** for the address. Add a **$3** backup allowance and **$12** contingency. Use rotated local logs and basic monitoring. Expected egress stays within the aggregated 100 GB/month allowance, with **$0** incremental transfer forecast. Total rounds to **$34.40** in credits and leaves **$65.60** of the reported $100. The formula uses unrounded meter amounts. Check posted usage daily while keeping the account on Free Plan. [EC2 Free Tier types](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) · [VPC pricing](https://aws.amazon.com/vpc/pricing/) · [Transfer allowance](https://aws.amazon.com/ec2/pricing/on-demand/)

### Historical comparison from December 22

Linux on-demand and gp3 rates were read from AWS's public catalog for Mumbai and Hyderabad. All listed hourly rates were the same in both regions. The follow-up rechecked Mumbai `t4g.small` Linux with no preinstalled software, `APS3-EBS:VolumeUsage.gp3`, `APS3-EBS:SnapshotUsage`, and the VPC IPv4 rate. Account-specific access, availability and quota still require the read-only console check.

| Free Plan advertised SKU | Architecture | vCPU / RAM | USD/h | EC2 for 984 h | Total with shared allowances |
| --- | --- | --- | ---: | ---: | ---: |
| t4g.small | ARM64 | 2 / 2 GiB | $0.01120 | $11.02 | **$35.93** |
| t3.small | AMD64 | 2 / 2 GiB | $0.02240 | $22.04 | $46.95 |
| t8i.small | AMD64 | 2 / 2 GiB | $0.02688 | $26.45 | $51.36 |
| c7i-flex.large | AMD64 | 2 / 4 GiB | $0.08479 | $83.43 | $108.34 |
| m7i-flex.large | AMD64 | 2 / 8 GiB | $0.10075 | $99.14 | $124.04 |

Conservative window is Dec 22 00:00 through Feb 1 00:00 IST, 41 days/984 hours. Shared additions are **$4.99** for 40 GiB × $0.0912/GiB-month × 41/30, **$4.92** for one IPv4 × $0.005/h, **$3** for bounded backups (EBS standard snapshots $0.05 per GiB-month), and **$12 contingency**. Base T4g meters before backup and contingency are $20.93. The candidate leaves **$64.07** of $100 in the estimate, above the requested $25 reserve. No VM-hour promotion or free IPv4 hours were assumed. Traffic is expected below AWS's published 100 GB/month eligible internet egress allowance. Use basic monitoring and rotated local logs. No CloudWatch Logs ingestion, additional IPv4, NAT, ALB, Route 53, paid support/Marketplace, provisioned extra disk performance, or paid AI. Treat credits and taxes shown by the account as authoritative and preserve the Free Plan. Credit exhaustion stops the Free Plan rather than assuring service continuity.

Sources for the quote. [AWS EC2 Free Plan types](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) · [Instances by region](https://docs.aws.amazon.com/ec2/latest/instancetypes/ec2-instance-regions.html) · [AWS Mumbai Linux rates](https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20%28Mumbai%29/Linux/index.json) · [AWS Hyderabad Linux rates](https://b0.p.awsstatic.com/pricing/2.0/meteredUnitMaps/ec2/USD/current/ec2-ondemand-without-sec-sel/Asia%20Pacific%20%28Hyderabad%29/Linux/index.json) · [Mumbai EBS catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-1/index.csv) · [Hyderabad EBS catalog](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-south-2/index.csv) · [IPv4 list price](https://aws.amazon.com/vpc/pricing/) · [Transfer and Unlimited CPU charges](https://aws.amazon.com/ec2/pricing/on-demand/) · [Standard credit mode](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-standard-mode.html) · [Free Plan and upgrade actions](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)

### Azure for Students backup

December 25 catalog checks reproduced the ARM64 VM, disk and IPv4 rates below. Account-specific Azure eligibility and credit balance remain unverified.

On December 24 the public Azure Consumption catalog listed Central India Linux `Standard_D2pls_v6` at **$0.04080/h**. It has two ARM64 Cobalt cores and 4 GiB RAM. The 912-hour forecast is **$62.11** with one VM ($37.21), a 32 GiB E4 LRS Standard SSD ($3.34 at $2.64/month), one Standard static IPv4 ($4.56 at $0.005/h), and allowances of $2 for disk operations, $3 for backups and $12 for contingency. Use local rotated logs. The transfer estimate assumes the published 100 GB/month internet egress allowance. The same 4 GiB plan on AMD64 `Standard_D2als_v6` at $0.052/h estimates **$72.33**. These are retail estimates. [Retail Prices API](https://learn.microsoft.com/en-us/rest/api/cost-management/retail-prices/azure-retail-prices) · [ARM64 VM](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dplsv6-series) · [AMD64 VM](https://learn.microsoft.com/en-us/azure/virtual-machines/sizes/general-purpose/dalsv6-series) · [Bandwidth](https://azure.microsoft.com/en-in/pricing/details/bandwidth/)

Check the active Azure for Students subscription, its balance and end date, spending limit, Central India SKU quota, selectable Ubuntu 24.04 architecture, disk and IP pricing, and actual credit eligibility in the portal. Use public 80/443 and narrowly scoped SSH on one static Standard IP. The same direct-IP certificate and Docker runbook apply. Make a fresh forecast if using a different region, size, AMI equivalent or disk. Get explicit approval before creation. [Student offer and eligibility](https://azure.microsoft.com/en-us/pricing/offers/ms-azr-0170p/) · [Regional quotas and capacity](https://learn.microsoft.com/en-us/azure/virtual-machines/quotas)

## Read-only account preflight

1. In AWS **Billing and Cost Management → Home**, verify the account says **Free plan**, the remaining balance covers the **$34.40** estimate plus the **$25 reserve**, and expiry covers January 31, 2027. Check **Credits** for available balance and service restrictions. The 912-hour quote assumes one VM and one IPv4. Other account usage draws from the same balance. AWS closes the Free Plan account when the plan ends unless it is upgraded. Keep the plan on Free. [Billing and Free Plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)
2. In **EC2 → Instances → Launch instances** select **Asia Pacific (Mumbai)**, preview the exact settings below and verify that the AMI, `t4g.small` and gp3 are selectable on this account. AWS publicly lists T4g in Mumbai and `t4g.small` and gp3 as Free Tier eligible. Note the actual AMI ID and name for the approved launch. [EC2 eligibility](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) · [Canonical image lookup](https://ubuntu.com/aws/docs/aws-how-to/instances/find-ubuntu-images/)
3. Inspect **EC2 → Network & Security → Elastic IPs** in Mumbai for any Free Plan or upgrade restriction before allocating. Confirm the proposed usage is allowed and credit-covered. An allocated address consumes its budget even while idle. [Elastic IP basics](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html)
4. Record the three checks and obtain explicit approval for the exact configuration and **$34.40 projected credit use** before creating resources. Stop if AWS prompts for Paid, the AMI adds software charges, credit eligibility is unclear, or the account balance and expiry fail the check.

## Launch, after approval

1. Use the **Mumbai** launch form and instance name `tomato-live`. Choose one official **Ubuntu Server 24.04 LTS ARM64** AMI from Canonical owner `099720109477`. The image name should start with `ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-`. Choose `t4g.small`, default/shared tenancy and On-Demand. In **Advanced details** choose **Standard** credit specification, **IMDSv2 required**, basic monitoring, and leave IAM instance profile and user data unset. In **Configure storage** use one encrypted **40 GiB gp3** root disk with the default AWS EBS key, 3,000 IOPS, 125 MiB/s and delete-on-termination. Review the settings before submitting the launch.
2. In **Network settings** choose an existing public subnet with a route to the internet gateway, disable auto-assign public IPv4, and select or create the `tomato-live` security group. Inbound rules are TCP 22 from your current public IPv4 `/32` and TCP 80/443 from `0.0.0.0/0`. Keep private service ports off the Internet. Select an SSH key pair with the private key kept locally. After launch, use **Elastic IPs → Allocate Elastic IP address**, choose Amazon's IPv4 pool, and associate the one address with the instance's primary private IPv4. Then SSH to `ubuntu@PUBLIC_IP`. [Attach an Elastic IP](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/working-with-ip-addresses.html)
3. Patch Ubuntu with `sudo apt update` and `sudo apt upgrade`. Install Git if absent. Check `uname -m` returns `aarch64`, then install Docker Engine and the Compose plugin and verify `docker version` and `docker compose version`. Use `sudo` or deliberate Docker group membership, which grants root-equivalent control. Inspect memory and disk before build. Build before starting services on 2 GiB. A small, encrypted-disk swap file can help the build, but sustained swapping during the benchmark fails the capacity gate. [Official Docker apt installation](https://docs.docker.com/engine/install/ubuntu/)
4. Clone the public repository into `/srv/tomato-live`, pin the exact reviewed commit and confirm a clean checkout. Run `install -m 600 .env.example .env.production` once on a fresh checkout and edit that file privately. Choose independent random JWT, PostgreSQL and Redis secrets. Set `DATABASE_URL=postgresql://tomato:<url-encoded-password>@postgres:5432/tomato?connection_limit=8` and `REDIS_URL=redis://:<url-encoded-password>@redis:6379`. Set the competition's exact `WEBHOOK_SECRET` in that file. Leave `EVAL_ENABLED=false` until the isolated sandbox is ready, then enable it for the competition. Optionally store an admin password hash for internal metrics login. Set the verified free AI provider and its key privately. Use `compose config --quiet` so the rendered configuration stays private.
5. For an owned hostname, set `PUBLIC_HOST` and point its DNS records at the static IP. The default Caddyfile obtains an ACME certificate and proxies unbuffered SSE. For AWS without buying a domain, use the IP certificate path below. Mount the certificate folders read-only. Do not expose Node directly.
6. Use the commands below as a repeatable release. The build target carries migrations; the runtime image is pruned and non-root. The migration container is a one-shot gate for both API and worker. Before updating a deployed release, take a verified backup and keep the previous immutable image tag and commit.

On the first deploy, create the app directory and clone with the SSH account. Set `REVIEWED_COMMIT` to the approved full SHA before switching revisions. Prepare `.env.production` and the certificate before running `compose up -d`.

```sh
sudo install -d -o ubuntu -g ubuntu -m 755 /srv/tomato-live
git clone https://github.com/punith26006/tomato-live.git /srv/tomato-live
cd /srv/tomato-live
git switch --detach "${REVIEWED_COMMIT:?Set the approved full commit SHA}"
git status --short
```

```sh
cd /srv/tomato-live
export TOMATO_ENV_FILE=.env.production
export TOMATO_IMAGE_TAG="$(git rev-parse --short HEAD)"
compose() { docker compose --env-file "$TOMATO_ENV_FILE" -f docker-compose.prod.yml "$@"; }
compose config --quiet
compose build --pull api migrate postgres redis proxy
# On first launch, issue the IP certificate below before starting the proxy.
compose up -d
compose ps
```

## No-purchase HTTPS on a public IPv4

Let's Encrypt offers publicly trusted short-lived IP certificates (~160 hours). Use **Certbot 5.4+** with IP/webroot support. Verify the client version, connectivity to port 80 and that the reserved IP is the address you will submit. On a fresh Ubuntu host with snapd, install the official Certbot snap. Before Caddy starts, issue a certificate for the Elastic IP. Keep certificate private material on the VM. [Certbot install options](https://certbot.eff.org/instructions?os=snap&ws=other) · [Certbot IP support](https://letsencrypt.org/2026/03/11/shorter-certs-certbot)

```sh
sudo snap install --classic certbot
sudo /snap/bin/certbot --version
sudo mkdir -p /var/www/tomato-acme
sudo /snap/bin/certbot certonly --standalone --preferred-profile shortlived \
  --ip-address "$PUBLIC_IP" --cert-name tomato-live -m "$ACME_EMAIL" --agree-tos
```

Set `PUBLIC_HOST` to that IP and `CADDY_CONFIG=./deploy/Caddyfile.ip` in `.env.production`. Start Compose. The IP Caddyfile reads the certificate from the mounted directory and serves HTTP ACME challenge files from the shared webroot. Set up a renewal hook that reloads the certificate in the running proxy. Run the staging renewal check with the hook and check the timer. Review the actual public cert with an ordinary TLS client and validate SSE before submission. [Let's Encrypt IP certs](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability) · [Caddy streaming](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

```sh
sudo install -d -m 755 /usr/local/sbin
sudo tee /usr/local/sbin/reload-tomato-caddy >/dev/null <<'SH'
#!/bin/sh
set -eu
proxy="$(/usr/bin/docker ps --filter label=com.docker.compose.project=tomato-live \
  --filter label=com.docker.compose.service=proxy --format '{{.ID}}')"
[ -n "$proxy" ]
exec /usr/bin/docker exec "$proxy" caddy reload --config /etc/caddy/Caddyfile --force
SH
sudo chmod 755 /usr/local/sbin/reload-tomato-caddy
sudo /snap/bin/certbot reconfigure --cert-name tomato-live --webroot -w /var/www/tomato-acme \
  --deploy-hook /usr/local/sbin/reload-tomato-caddy
sudo /snap/bin/certbot renew --cert-name tomato-live --dry-run --run-deploy-hooks
systemctl list-timers --all 'snap.certbot.renew.timer'
compose exec -T proxy caddy reload --config /etc/caddy/Caddyfile --force
```

## Verify from a separate machine

- Verify TLS, docs, dependency health and `/health/worker`. Compare the raw HMAC path, stage changes, offer expiry, rider silence and ownership checks against [CONTRACTS.md](CONTRACTS.md).
- Run `TOMATO_URL=https://PUBLIC_HOST TOMATO_SMOKE_NATIVE_AI=1 node --env-file=.env scripts/smoke.mjs` with the sandbox webhook value available privately. This checks payment replay, dispatch, matching SSE GPS updates, final ETA and two `llm_tools` replies on an actual delivered record. Then use a synthetic overdue order in the isolated sandbox for ops classification. For example, keep one order unpaid in PLACED with a delivery promise in the past, ask as its owner, and compare `delay_reason=PAYMENT_PENDING` and the tool facts against PostgreSQL. Repeat with a paid overdue order in ACCEPTED and expect `RESTAURANT_DELAY`. Check `mode=llm_tools` and use the server's provider instrumentation or an isolated debugging session to confirm the selected native tool when needed. Record the mode and comparison without provider payloads or credentials.
- In test traffic, check `/health/ready` returns 503 after sustained worker shutdown/eventual heartbeat expiry, then goes 200 after recovery. Redis AOF and outbox must survive restart. Try a staged failure with a pending order before evaluator use. All operational metrics require admin locally and Caddy blocks public `/metrics`.
- Run 100 riders/300 orders over 120 seconds from another machine. Use the database invariant check only where a protected database URL is reachable, such as on the VM via an SSH session, never by opening PostgreSQL publicly. Record CPU credit balance, CPU use, process memory, swap activity, p95, active offers and due backlog. Switch to Azure if persistent throttle or memory pressure jeopardizes dispatch. Do not run expensive repeated loads blindly.
- Confirm HTTPS renewal, Free Plan and balance daily through January. Review actual and forecast credit use at $50 and pause any new usage if the forecast approaches $75. AWS Budgets monitoring and notifications are free if available on the plan. Alerts do not stop usage automatically. Preserve the Elastic IP through the evaluator's window and plan an approved shutdown and IP release after it ends. Submission is manual. [AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)

## Bonus rollout

Start the release with one worker and both bonus flags off. After the baseline smoke, use `compose up -d --no-build --scale worker=2 worker` for the approved two-worker check. Use the same feature settings on every worker. Qualify the host with two separate 300-order runs, zero unresolved timeouts, zero duplicate assignments, capacity violations or duplicate applied payments, and a draining outbox. Observe host memory, CPU credits, swap and worker health. Exercise batching alone, surge alone and both flags together after the baseline passes. Keep flags off if a configuration threatens mandatory behavior. The bonus migration is additive and must run before the release starts.

The final December 25 deployment uses `EVAL_ENABLED=true`, `BATCH_ENABLED=true` and `SURGE_ENABLED=true`. If evaluator latency or correctness regresses, set the two dispatch flags to `false` in the existing mode-600 production environment file and recreate the API and both workers with the released tag.

```sh
cd ~/tomato-live
export TOMATO_ENV_FILE=.env.production TOMATO_IMAGE_TAG=ac2d703 TOMATO_URL=https://15.252.32.182
docker compose --env-file "$TOMATO_ENV_FILE" -f docker-compose.prod.yml up -d --no-deps --no-build --force-recreate --scale worker=2 api worker
bash scripts/release.sh health
```

The Caddy-only rollback uses the retained prior proxy tag under the same Compose project and volumes. It can be run without changing the application services.

```sh
TOMATO_IMAGE_TAG=8c78cd9 docker compose --env-file .env.production -f docker-compose.prod.yml up -d --no-deps --no-build proxy
```

### 2 GiB trial settings

These are the resource settings used for the shared two-core lab profile. On EC2 the two vCPUs are shared by the whole host. Fixed fractions throttled the API and filled its eight-connection transaction pool during a burst. The deployment profile gives each container access to shared host CPU time while retaining memory limits. [Timeout measurements](BENCHMARKS.md#day-5-transaction-timeout-investigation)

```dotenv
API_MEMORY_LIMIT=352m
WORKER_MEMORY_LIMIT=256m
POSTGRES_MEMORY_LIMIT=384m
REDIS_MEMORY_LIMIT=160m
CADDY_MEMORY_LIMIT=80m
API_CPUS=0
WORKER_CPUS=0
POSTGRES_CPUS=0
REDIS_CPUS=0
CADDY_CPUS=0
NODE_OPTIONS=--max-old-space-size=180
REDIS_MAXMEMORY=96mb
WORKER_CONCURRENCY=6
BATCH_ENABLED=false
SURGE_ENABLED=false
```

With two workers the steady-state container caps total 1,488 MiB. About 560 MiB remains nominally for Linux and Docker. Measure actual free memory after boot. Node's setting caps its old-generation heap, and the container cap covers total memory. PostgreSQL uses 96 MiB shared buffers, 40 connections and 2 MiB work memory per operation. The API and two workers can each open eight pooled connections, with separate notification listeners and a margin for administration. Redis keeps AOF enabled and uses `noeviction`. Each service rotates a maximum of three 10 MiB logs. Track EC2 credit balance in Standard mode, host memory, reclaim and swap along with application readiness. [Constrained workload evidence](BENCHMARKS.md)

The t4g.small earns 24 CPU credits per hour and has a 20% baseline on each vCPU. T4g Standard receives no launch credits. Building images and running a benchmark immediately after launch can therefore run into baseline throttling. Build first, confirm `CPUCreditBalance` has recovered, and record it before and after the official live run. Switch to an account-eligible alternative within the confirmed budget if throttling persists at evaluator intensity. [EC2 credit table](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-credits-baseline-concepts.html) · [Credit monitoring](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-monitoring-cpu-credits.html)

## Backup and rollback

The Linux release wrapper checks environment permissions and syntax, builds and starts the stack, checks public readiness, and runs backup, restore verification and compatible rollback. Pass the same Compose project and the existing, owner-only environment file on each invocation.

```sh
export TOMATO_ENV_FILE=/srv/tomato-live/.env.production
export TOMATO_URL="https://${PUBLIC_IP:?Set the approved Elastic IP}"
export TOMATO_IMAGE_TAG="$(git rev-parse --short HEAD)"
bash scripts/release.sh up
bash scripts/release.sh health
bash scripts/release.sh backup /absolute/private/path/tomato-before-release.dump
bash scripts/release.sh restore-check /absolute/private/path/tomato-before-release.dump
# Run an approved rollback only after confirming schema compatibility and the prior local image tag.
# TOMATO_IMAGE_TAG=reviewed-prior-tag bash scripts/release.sh rollback
```

The restore check uses a new, temporary database inside the PostgreSQL container. The wrapper drops that temporary database on exit and leaves the live database intact. A real restore and cutover require separate authorization and a verified backup.

Take a bounded encrypted/off-host PostgreSQL custom-format dump before releases and periodically during evaluation. Use a protected path and consume standard snapshots only within the forecast. Redis AOF belongs on its named volume with noeviction. PostgreSQL is the business authority; lost cache locations need new authorized pings. Before restoring state in production, stop the API/worker, restore the dump to a separate sandbox schema/instance and verify state/locks, then follow a separately approved cutover plan. Never run `compose down -v` against production.

```sh
umask 077
compose exec -T postgres pg_dump -U tomato -Fc tomato > tomato-backup.dump
pg_restore --list tomato-backup.dump
```

For application rollback after a compatible additive migration, select the previous built tag and reviewed configuration, then recreate only API and worker. Leave PostgreSQL and Redis volumes intact. Do not run a destructive down-migration against live data. If the old app is incompatible, roll forward or restore into an isolated volume and plan a deliberate cutover. Verify docs, readiness, paid flow and SSE after rollback.

## Launch verification record

1. Verify Free Plan, credit balance and expiry in Billing. Confirm Mumbai AMI, instance, gp3 and Elastic IP are available without a plan change.
2. Obtain explicit approval of the exact configuration and cost. Launch the approved host and restrict SSH to the operator's IP. Keep only HTTP and HTTPS public.
3. Install Docker, pin the reviewed Git commit and configure owner-only environment files. Enter the official evaluator webhook secret from the brief and a verified Free Tier Gemini key privately. Start in the isolated evaluator environment.
4. Attach the retained Elastic IP, get the short-lived certificate, and configure the renewal timer and Caddy reload. Apply migrations and start the stack using the release wrapper.
5. Verify public Swagger, actor hook, exact required routes, owner isolation, HMAC and replay protection, SSE and ETA. Test in a separate network and an incognito window. Confirm both official support prompts use genuine hosted Gemini and exercise ops delay classification.
6. Verify the three optional bonus paths individually. Run the official 100-rider workload and check PostgreSQL invariants. Observe CPU credits, RAM, swap, storage, due outbox, queue and health. Keep bonus settings off if lab or live results show a meaningful regression.
7. Record restart recovery and the independent client's public result. Confirm the credit forecast and certificate renewal through January 31. Record the actual live URL and update the [submission checklist](SUBMISSION.md).

Use the [live verification record](LIVE_VERIFICATION.md) for results. Wait at least one full 60-second GPS presence window plus margin between synthetic workloads in the same pickup area. A prior cohort may still receive offers until its locations expire.

## Daily checklist through January 31

1. Open public readiness and Swagger. Confirm both worker replicas report healthy and check for old due outbox rows or repeated database timeouts.
2. Check the actual public TLS certificate expiry and Certbot timer. Verify the first unattended renewal from the public client and confirm the proxy serves the new certificate.
3. Check Billing for the Free Plan, posted and estimated credit consumption, and the January 31 forecast. Check `CPUCreditBalance` and instance CPU utilization before long workloads.
4. Check memory, swap, disk and container restarts with `docker stats --no-stream`, `free -h`, `swapon --show` and `df -h`. Keep protected PostgreSQL backups and verify restore into a separate database.
5. Keep the evaluation hook in the competition sandbox. Watch 429s and AI quota failures during evaluation. Preserve the public IP and avoid changing runtime flags or the listener while the evaluator is active.

Use `pg_stat_activity` and authenticated Redis `INFO memory` on the private network if a throughput issue develops. [AWS CPU credit monitoring](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/burstable-performance-instances-monitoring-cpu-credits.html)
