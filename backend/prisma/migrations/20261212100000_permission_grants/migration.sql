CREATE TYPE "PermissionGrantStatus" AS ENUM ('requested', 'reviewed', 'approved', 'activated', 'rejected', 'revoked');
CREATE TABLE "permission_grant_requests" (
  "id" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "targetUserId" TEXT NOT NULL,
  "status" "PermissionGrantStatus" NOT NULL DEFAULT 'requested',
  "requestedById" TEXT NOT NULL,
  "reviewedById" TEXT,
  "approvedById" TEXT,
  "activatedById" TEXT,
  "reason" TEXT NOT NULL,
  "rejectionReason" TEXT,
  "expiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "permission_grant_requests_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "permission_grant_requests_targetUserId_permission_status_idx" ON "permission_grant_requests"("targetUserId", "permission", "status");
CREATE TABLE "user_permissions" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "permission" TEXT NOT NULL,
  "grantRequestId" TEXT NOT NULL,
  "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "revokedById" TEXT,
  "revokeReason" TEXT,
  CONSTRAINT "user_permissions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "user_permissions_grantRequestId_key" ON "user_permissions"("grantRequestId");
CREATE INDEX "user_permissions_userId_permission_idx" ON "user_permissions"("userId", "permission");
