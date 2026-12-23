# Deployment runbook

## Decision and approval gate

**Candidate for approval** · One Ubuntu 24.04 ARM64 `t4g.small` in Mumbai (`ap-south-1`), **Standard** CPU credits, one encrypted **40 GiB gp3** root disk at baseline 3,000 IOPS / 125 MB/s, and one public Elastic IPv4. Run API, one worker, PostgreSQL, Redis and Caddy on the same host. The account is reported as AWS Free Plan with $100 and expiry June 22, 2027. Verify that in the account and verify the instance and network resources are selectable on Free immediately before provisioning. **No EC2 has been provisioned. Exact user approval is required before launch.**

**This is a 2 GiB trial.** Native ARM64 production images passed CI. The public workload must still prove capacity and CPU-credit behavior. Standard mode limits CPU when credits run down and avoids Unlimited surplus-credit charges. Stop and choose protected Azure for Students on a 4 GiB AMD64 VM if 2 GiB is insufficient, sustained CPU throttling harms dispatch, or the console requires Paid for any selected resource. [ARM64 CI job](https://github.com/punith26006/tomato-live/actions/runs/50971842898/job/157358865204)

### Verified AWS prices · December 22, 2026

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

## Read-only account preflight

1. In AWS **Billing and Cost Management → Home**, verify the account says **Free plan**, the remaining balance covers this estimate plus the **$25 reserve**, and expiry covers January 31, 2027. Check **Credits** for available balance and service restrictions. The 984-hour quote assumes one VM and one IPv4. Other account usage draws from the same balance. AWS describes Free Plan usage as no-charge and closes the account when the plan ends unless it is upgraded. Keep the plan on Free. [Billing and Free Plan](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)
2. In **EC2 → Instances → Launch instances** select **Asia Pacific (Mumbai)**, preview the exact settings below and verify that the AMI, `t4g.small` and gp3 are selectable on this account. AWS publicly lists T4g in Mumbai and `t4g.small` and gp3 as Free Tier eligible. Note the actual AMI ID and name for the approved launch. [EC2 eligibility](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/ec2-free-tier-usage.html) · [Canonical image lookup](https://ubuntu.com/aws/docs/aws-how-to/instances/find-ubuntu-images/)
3. Inspect **EC2 → Network & Security → Elastic IPs** in Mumbai for any Free Plan or upgrade restriction before allocating. Confirm the proposed usage is allowed and credit-covered. An allocated address consumes its budget even while idle. [Elastic IP basics](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/elastic-ip-addresses-eip.html)
4. Record the three checks and obtain explicit approval for the exact configuration and **$35.93 projected credit use** before creating resources. Stop if AWS prompts for Paid, the AMI adds software charges, credit eligibility is unclear, or the account balance and expiry fail the check.

## Launch, after approval

1. Use the **Mumbai** launch form and instance name `tomato-live`. Choose one official **Ubuntu Server 24.04 LTS ARM64** AMI from Canonical owner `099720109477`. The image name should start with `ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-`. Choose `t4g.small`, default/shared tenancy and On-Demand. In **Advanced details** choose **Standard** credit specification, **IMDSv2 required**, basic monitoring, and leave IAM instance profile and user data unset. In **Configure storage** use one encrypted **40 GiB gp3** root disk with the default AWS EBS key, 3,000 IOPS, 125 MiB/s and delete-on-termination. Review the settings before submitting the launch.
2. In **Network settings** choose an existing public subnet with a route to the internet gateway, disable auto-assign public IPv4, and select or create the `tomato-live` security group. Inbound rules are TCP 22 from your current public IPv4 `/32` and TCP 80/443 from `0.0.0.0/0`. Keep private service ports off the Internet. Select an SSH key pair with the private key kept locally. After launch, use **Elastic IPs → Allocate Elastic IP address**, choose Amazon's IPv4 pool, and associate the one address with the instance's primary private IPv4. Then SSH to `ubuntu@PUBLIC_IP`. [Attach an Elastic IP](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/working-with-ip-addresses.html)
3. Patch Ubuntu with `sudo apt update` and `sudo apt upgrade`. Install Git if absent. Check `uname -m` returns `aarch64`, then install Docker Engine and the Compose plugin and verify `docker version` and `docker compose version`. Use `sudo` or deliberate Docker group membership, which grants root-equivalent control. Inspect memory and disk before build. Build before starting services on 2 GiB. A small, encrypted-disk swap file can help the build, but sustained swapping during the benchmark fails the capacity gate. [Official Docker apt installation](https://docs.docker.com/engine/install/ubuntu/)
4. Clone the public repository into `/srv/tomato-live`, pin the exact reviewed commit and confirm a clean checkout. Run `install -m 600 .env.example .env.production` once on a fresh checkout and edit that file privately. Choose independent random JWT, PostgreSQL and Redis secrets. Set `DATABASE_URL=postgresql://tomato:<url-encoded-password>@postgres:5432/tomato?connection_limit=5` and `REDIS_URL=redis://:<url-encoded-password>@redis:6379`. Set the competition's exact `WEBHOOK_SECRET` in that file. Leave `EVAL_ENABLED=false` until the isolated sandbox is ready, then enable it for the competition. Optionally store an admin password hash for internal metrics login. Set the verified free AI provider and its key privately. Use `compose config --quiet` so the rendered configuration stays private.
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
compose build api migrate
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

- Verify TLS, docs, dependency health and `/health/worker`. Compare the raw HMAC path, stage changes, offer expiry, rider silence and logout/authorization against [CONTRACTS.md](CONTRACTS.md).
- Run `TOMATO_URL=https://PUBLIC_HOST TOMATO_SMOKE_NATIVE_AI=1 node --env-file=.env scripts/smoke.mjs` with the sandbox webhook value available privately. This uses real HTTP, payment retry, queue/worker, matching SSE GPS updates, final ETA and model tool calls for both official questions. Test native reply before enabling a provider globally. Never log credentials.
- In test traffic, check `/health/ready` returns 503 after sustained worker shutdown/eventual heartbeat expiry, then goes 200 after recovery. Redis AOF and outbox must survive restart. Try a staged failure with a pending order before evaluator use. All operational metrics require admin locally and Caddy blocks public `/metrics`.
- Run 100 riders/300 orders over 120 seconds from another machine. Use the database invariant check only where a protected database URL is reachable, such as on the VM via an SSH session, never by opening PostgreSQL publicly. Record CPU credit balance, CPU use, process memory, swap activity, p95, active offers and due backlog. Switch to Azure if persistent throttle or memory pressure jeopardizes dispatch. Do not run expensive repeated loads blindly.
- Confirm HTTPS renewal, Free Plan and balance daily through January. Review actual and forecast credit use at $50 and pause any new usage if the forecast approaches $75. AWS Budgets monitoring and notifications are free if available on the plan. Alerts do not stop usage automatically. Preserve the Elastic IP through the evaluator's window and plan an approved shutdown and IP release after it ends. Submission is manual. [AWS Budgets pricing](https://aws.amazon.com/aws-cost-management/aws-budgets/pricing/)

## Bonus rollout

Start the December 25 release with one worker and both bonus flags off. After the baseline smoke, use the same feature settings on every worker. During the approved rollout, compare the two-worker workload and watch host memory, CPU credits, swap, due outbox age and worker health. Revert the flags if the host cannot sustain the evaluator workload. The bonus migration is additive and must run before the release starts.

## Backup and rollback

Take a bounded encrypted/off-host PostgreSQL custom-format dump before releases and periodically during evaluation. Use a protected path and consume standard snapshots only within the forecast. Redis AOF belongs on its named volume with noeviction. PostgreSQL is the business authority; lost cache locations need new authorized pings. Before restoring state in production, stop the API/worker, restore the dump to a separate sandbox schema/instance and verify state/locks, then follow a separately approved cutover plan. Never run `compose down -v` against production.

```sh
umask 077
compose exec -T postgres pg_dump -U tomato -Fc tomato > tomato-backup.dump
pg_restore --list tomato-backup.dump
```

For application rollback after a compatible additive migration, select the previous built tag and reviewed configuration, then recreate only API and worker. Leave PostgreSQL and Redis volumes intact. Do not run a destructive down-migration against live data. If the old app is incompatible, roll forward or restore into an isolated volume and plan a deliberate cutover. Verify docs, readiness, paid flow and SSE after rollback.
