import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';

import type { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { TasteQueryDto } from './spotify.dto';
import { compareTasteProfiles } from './taste-comparison';

const INVITE_LIFETIME_MS = 24 * 60 * 60 * 1000;

function readRankedItems(value: Prisma.JsonValue) {
  if (!Array.isArray(value)) {
    throw new InternalServerErrorException('Invalid saved taste profile');
  }

  return value.map((item) => {
    if (
      item === null ||
      typeof item !== 'object' ||
      Array.isArray(item) ||
      typeof item.spotifyId !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.rank !== 'number'
    ) {
      throw new InternalServerErrorException('Invalid saved taste profile');
    }

    return { spotifyId: item.spotifyId, name: item.name, rank: item.rank };
  });
}

@Injectable()
export class TasteComparisonService {
  constructor(private readonly prisma: PrismaService) {}

  async listInvites(userId: string) {
    const invites = await this.prisma.tasteComparisonInvite.findMany({
      where: { OR: [{ inviterId: userId }, { recipientId: userId }] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: {
        id: true,
        inviterId: true,
        inviter: { select: { username: true } },
        recipient: { select: { username: true } },
        timeRange: true,
        createdAt: true,
        expiresAt: true,
        acceptedAt: true,
        result: { select: { inviteId: true } },
      },
    });

    const now = Date.now();
    return invites.map((invite) => {
      const sent = invite.inviterId === userId;
      let status = 'pending';
      if (invite.acceptedAt) {
        status = 'accepted';
      } else if (invite.expiresAt.getTime() <= now) {
        status = 'expired';
      }

      return {
        id: invite.id,
        direction: sent ? 'sent' : 'received',
        otherUsername: sent
          ? invite.recipient.username
          : invite.inviter.username,
        timeRange: invite.timeRange,
        status,
        createdAt: invite.createdAt,
        expiresAt: invite.expiresAt,
        acceptedAt: invite.acceptedAt,
        hasResult: invite.result !== null,
      };
    });
  }

  async getResult(userId: string, inviteId: string) {
    const invite = await this.prisma.tasteComparisonInvite.findFirst({
      where: {
        id: inviteId,
        acceptedAt: { not: null },
        OR: [{ inviterId: userId }, { recipientId: userId }],
      },
      select: {
        timeRange: true,
        result: { select: { sharedArtists: true, sharedTracks: true } },
      },
    });

    if (!invite?.result) {
      throw new NotFoundException('Comparison result not found');
    }

    const { sharedArtists, sharedTracks } = invite.result;
    if (!Array.isArray(sharedArtists) || !Array.isArray(sharedTracks)) {
      throw new InternalServerErrorException('Invalid saved comparison');
    }

    return {
      timeRange: invite.timeRange,
      sharedArtists,
      sharedTracks,
      sharedArtistCount: sharedArtists.length,
      sharedTrackCount: sharedTracks.length,
    };
  }

  async createInvite(
    inviterId: string,
    recipientUsername: string,
    timeRange: TasteQueryDto['timeRange'],
  ) {
    const recipient = await this.prisma.user.findUnique({
      where: { username: recipientUsername.toLowerCase() },
      select: { id: true },
    });

    if (!recipient) {
      throw new NotFoundException('Recipient not found');
    }

    if (recipient.id === inviterId) {
      throw new BadRequestException('You cannot invite yourself');
    }

    return this.prisma.tasteComparisonInvite.create({
      data: {
        inviterId,
        recipientId: recipient.id,
        timeRange,
        expiresAt: new Date(Date.now() + INVITE_LIFETIME_MS),
      },
      select: { id: true, timeRange: true, expiresAt: true },
    });
  }

  async acceptInvite(recipientId: string, inviteId: string) {
    return this.prisma.$transaction(async (tx) => {
      const invite = await tx.tasteComparisonInvite.findFirst({
        where: { id: inviteId, recipientId },
        select: { inviterId: true, timeRange: true },
      });

      if (!invite) {
        throw new NotFoundException('Invite not found');
      }

      const now = new Date();
      const accepted = await tx.tasteComparisonInvite.updateMany({
        where: {
          id: inviteId,
          recipientId,
          acceptedAt: null,
          expiresAt: { gt: now },
        },
        data: { acceptedAt: now },
      });

      if (accepted.count === 0) {
        throw new ConflictException('Invite expired or already accepted');
      }

      const profiles = await tx.spotifyTasteProfile.findMany({
        where: {
          timeRange: invite.timeRange,
          connection: { userId: { in: [invite.inviterId, recipientId] } },
        },
        select: {
          id: true,
          timeRange: true,
          artists: true,
          tracks: true,
          connection: { select: { userId: true } },
        },
      });

      const inviter = profiles.find(
        (profile) => profile.connection.userId === invite.inviterId,
      );
      const recipient = profiles.find(
        (profile) => profile.connection.userId === recipientId,
      );

      if (!inviter || !recipient) {
        throw new ConflictException(
          'Both users must sync a profile for this time range',
        );
      }

      const result = compareTasteProfiles(
        {
          timeRange: inviter.timeRange,
          artists: readRankedItems(inviter.artists),
          tracks: readRankedItems(inviter.tracks),
        },
        {
          timeRange: recipient.timeRange,
          artists: readRankedItems(recipient.artists),
          tracks: readRankedItems(recipient.tracks),
        },
      );
      await tx.tasteComparisonResult.create({
        data: {
          inviteId,
          inviterProfileId: inviter.id,
          recipientProfileId: recipient.id,
          sharedArtists: result.sharedArtists,
          sharedTracks: result.sharedTracks,
        },
      });

      return result;
    });
  }
}
