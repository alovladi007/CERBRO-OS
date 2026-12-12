# Draft isolated-network baseline; no IGW, NAT, transit gateway, peering,
# public compute, RDS, job roles or cross-account trust. Separate account root.
locals {
  plane_cidr = var.plane == "research" ? "10.58.0.0/16" : "10.59.0.0/16"
}
data "aws_availability_zones" "available" {
  state = "available"
}
resource "aws_vpc" "private" {
  cidr_block           = local.plane_cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags = { Name = "${local.namespace}-private" }
}
resource "aws_subnet" "private" {
  count                   = 2
  vpc_id                  = aws_vpc.private.id
  cidr_block              = cidrsubnet(local.plane_cidr, 4, count.index)
  availability_zone       = data.aws_availability_zones.available.names[count.index]
  map_public_ip_on_launch = false
  tags = { Name = "${local.namespace}-private-${count.index + 1}" }
}
resource "aws_route_table" "private" {
  count  = 2
  vpc_id = aws_vpc.private.id
  tags = { Name = "${local.namespace}-private-route-${count.index + 1}" }
}
resource "aws_route_table_association" "private" {
  count          = 2
  subnet_id      = aws_subnet.private[count.index].id
  route_table_id = aws_route_table.private[count.index].id
}
resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.private.id
  service_name      = "com.amazonaws.${local.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = aws_route_table.private[*].id
  tags = { Name = "${local.namespace}-s3" }
}
resource "aws_security_group" "kms_endpoint" {
  name        = "${local.namespace}-kms-endpoint"
  description = "Only private VPC TCP/443 can contact KMS endpoint"
  vpc_id      = aws_vpc.private.id
  ingress {
    description = "HTTPS from this VPC only"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = [local.plane_cidr]
  }
  egress {
    description = "Replies and VPC only"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = [local.plane_cidr]
  }
}
resource "aws_vpc_endpoint" "kms" {
  vpc_id              = aws_vpc.private.id
  service_name        = "com.amazonaws.${local.region}.kms"
  vpc_endpoint_type   = "Interface"
  private_dns_enabled = true
  subnet_ids          = aws_subnet.private[*].id
  security_group_ids  = [aws_security_group.kms_endpoint.id]
  tags = { Name = "${local.namespace}-kms" }
}
output "private_subnet_ids" {
  value = aws_subnet.private[*].id
}
output "private_vpc_id" {
  value = aws_vpc.private.id
}
