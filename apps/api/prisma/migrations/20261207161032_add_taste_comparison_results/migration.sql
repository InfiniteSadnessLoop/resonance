-- CreateTable
CREATE TABLE "TasteComparisonResult" (
    "inviteId" TEXT NOT NULL,
    "inviterProfileId" TEXT NOT NULL,
    "recipientProfileId" TEXT NOT NULL,
    "sharedArtists" JSONB NOT NULL,
    "sharedTracks" JSONB NOT NULL,

    CONSTRAINT "TasteComparisonResult_pkey" PRIMARY KEY ("inviteId")
);

-- CreateIndex
CREATE INDEX "TasteComparisonResult_inviterProfileId_idx" ON "TasteComparisonResult"("inviterProfileId");

-- CreateIndex
CREATE INDEX "TasteComparisonResult_recipientProfileId_idx" ON "TasteComparisonResult"("recipientProfileId");

-- AddForeignKey
ALTER TABLE "TasteComparisonResult" ADD CONSTRAINT "TasteComparisonResult_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "TasteComparisonInvite"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TasteComparisonResult" ADD CONSTRAINT "TasteComparisonResult_inviterProfileId_fkey" FOREIGN KEY ("inviterProfileId") REFERENCES "SpotifyTasteProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TasteComparisonResult" ADD CONSTRAINT "TasteComparisonResult_recipientProfileId_fkey" FOREIGN KEY ("recipientProfileId") REFERENCES "SpotifyTasteProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
