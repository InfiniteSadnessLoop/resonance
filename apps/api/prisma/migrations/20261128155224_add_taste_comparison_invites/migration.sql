-- CreateTable
CREATE TABLE "TasteComparisonInvite" (
    "id" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "timeRange" "SpotifyTimeRange" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),

    CONSTRAINT "TasteComparisonInvite_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TasteComparisonInvite_inviterId_idx" ON "TasteComparisonInvite"("inviterId");

-- CreateIndex
CREATE INDEX "TasteComparisonInvite_recipientId_expiresAt_idx" ON "TasteComparisonInvite"("recipientId", "expiresAt");

-- AddForeignKey
ALTER TABLE "TasteComparisonInvite" ADD CONSTRAINT "TasteComparisonInvite_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TasteComparisonInvite" ADD CONSTRAINT "TasteComparisonInvite_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
