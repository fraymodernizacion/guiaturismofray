import fs from 'fs';
import path from 'path';
import { asc, eq, notInArray } from 'drizzle-orm';
import { db } from './index.ts';
import {
  audioguidesTable,
  eventsTable,
  mediaUploadsTable,
  placesTable,
  siteConfigTable,
  siteVisitsTable,
} from './schema.ts';
import {
  INITIAL_AUDIOGUIDES,
  INITIAL_EVENTS,
  INITIAL_PLACES,
} from '../data/initialData.ts';
import { DEFAULT_SITE_CONFIG } from '../data/defaultSiteConfig.ts';
import type { Audioguide, Place, TouristEvent } from '../types.ts';
import type { SiteConfig } from '../types/siteConfig.ts';
import bundledSnapshotMeta from '../../data/snapshot_meta.json';
import bundledPlaces from '../../data/places.json';
import bundledEvents from '../../data/events.json';
import bundledAudioguides from '../../data/audioguides.json';
import bundledSiteConfig from '../../data/site_config.json';

const SNAPSHOT_SYNC_KEY = 'snapshot_sync_state';

const REMOVED_PLACE_IDS = new Set([
  'campanas-del-rosario',
  'casa-de-te-la-calera',
  'helados-plaza-sanjose',
  'casona-piedra-blanca',
  'parrilla-el-quincho',
  'astor-pizza-in-te-glia',
  'buena-vida-resto',
  'cabanas-sol-sierras',
]);

interface SnapshotMeta {
  version: string;
  exportedAt?: string;
  placesCount?: number;
  mediaCount?: number;
}

let snapshotSyncPromise: Promise<void> | null = null;

function inferImageMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}

function readJsonArrayIfExists<T>(filePath: string): T[] | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    return null;
  }
}

function readJsonObjectIfExists<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function toPlaceRow(place: Place, sortOrder: number) {
  return {
    id: place.id,
    name: place.name,
    category: place.category,
    secondaryCategories: place.secondaryCategories ?? null,
    subCategory: place.subCategory ?? null,
    shortDescription: place.shortDescription ?? '',
    description: place.description ?? '',
    address: place.address ?? '',
    locality: place.locality ?? '',
    localityId: place.localityId ?? null,
    lat: typeof place.lat === 'number' && !isNaN(place.lat) ? place.lat : 0,
    lng: typeof place.lng === 'number' && !isNaN(place.lng) ? place.lng : 0,
    image: place.image ?? '',
    gallery: Array.isArray(place.gallery) ? place.gallery : [],
    openingHours: place.openingHours ?? '',
    phone: place.phone ?? '',
    whatsapp: place.whatsapp ?? '',
    instagram: place.instagram ?? null,
    facebook: place.facebook ?? null,
    tags: Array.isArray(place.tags) ? place.tags : [],
    services: Array.isArray(place.services) ? place.services : [],
    priceLevel: place.priceLevel ?? null,
    featured: Boolean(place.featured),
    isImperdible: Boolean(place.isImperdible),
    audioguideId: place.audioguideId ?? null,
    validationStatus: place.validationStatus ?? null,
    validationNote: place.validationNote ?? null,
    sourceGuide: place.sourceGuide ?? null,
    photoPendingNote: place.photoPendingNote ?? null,
    photoCredit: place.photoCredit ?? null,
    trekkingInfo: place.trekkingInfo ?? null,
    isHeritageEsquiu: Boolean(place.isHeritageEsquiu),
    googleMapsUrl: place.googleMapsUrl ?? null,
    safetyWarning: place.safetyWarning ?? null,
    sortOrder,
    updatedAt: new Date(),
  };
}

function fromPlaceRow(row: typeof placesTable.$inferSelect): Place {
  const place: Place = {
    id: row.id,
    name: row.name,
    category: row.category,
    shortDescription: row.shortDescription,
    description: row.description,
    address: row.address,
    locality: row.locality,
    lat: row.lat,
    lng: row.lng,
    image: row.image,
    gallery: Array.isArray(row.gallery) ? row.gallery : [],
    openingHours: row.openingHours,
    phone: row.phone,
    whatsapp: row.whatsapp,
    tags: Array.isArray(row.tags) ? row.tags : [],
    services: Array.isArray(row.services) ? row.services : [],
  };

  if (row.secondaryCategories && row.secondaryCategories.length > 0) {
    place.secondaryCategories = row.secondaryCategories;
  }
  if (row.subCategory) place.subCategory = row.subCategory;
  if (row.localityId) {
    place.localityId = row.localityId as Place['localityId'];
  }
  if (row.instagram) place.instagram = row.instagram;
  if (row.facebook) place.facebook = row.facebook;
  if (row.priceLevel) place.priceLevel = row.priceLevel;
  if (row.featured) place.featured = row.featured;
  if (row.isImperdible) place.isImperdible = row.isImperdible;
  if (row.audioguideId) place.audioguideId = row.audioguideId;
  if (row.validationStatus) place.validationStatus = row.validationStatus;
  if (row.validationNote) place.validationNote = row.validationNote;
  if (row.sourceGuide) place.sourceGuide = row.sourceGuide;
  if (row.photoPendingNote) place.photoPendingNote = row.photoPendingNote;
  if (row.photoCredit) place.photoCredit = row.photoCredit;
  if (row.trekkingInfo) place.trekkingInfo = row.trekkingInfo;
  if (row.isHeritageEsquiu) place.isHeritageEsquiu = row.isHeritageEsquiu;
  if (row.googleMapsUrl) place.googleMapsUrl = row.googleMapsUrl;
  if (row.safetyWarning) place.safetyWarning = row.safetyWarning;

  return place;
}

function toEventRow(event: TouristEvent, sortOrder: number) {
  return {
    id: event.id,
    title: event.title,
    date: event.date,
    dateBadge: event.dateBadge,
    time: event.time,
    category: event.category,
    locationName: event.locationName,
    address: event.address,
    lat: typeof event.lat === 'number' && !isNaN(event.lat) ? event.lat : 0,
    lng: typeof event.lng === 'number' && !isNaN(event.lng) ? event.lng : 0,
    description: event.description ?? '',
    image: event.image ?? '',
    isFree: Boolean(event.isFree),
    priceText: event.priceText ?? null,
    organizer: event.organizer ?? null,
    placeId: event.placeId ?? null,
    sortOrder,
    updatedAt: new Date(),
  };
}

function fromEventRow(row: typeof eventsTable.$inferSelect): TouristEvent {
  const event: TouristEvent = {
    id: row.id,
    title: row.title,
    date: row.date,
    dateBadge: row.dateBadge,
    time: row.time,
    category: row.category as TouristEvent['category'],
    locationName: row.locationName,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    description: row.description,
    image: row.image,
    isFree: row.isFree,
  };
  if (row.priceText) event.priceText = row.priceText;
  if (row.organizer) event.organizer = row.organizer;
  if (row.placeId) event.placeId = row.placeId;
  return event;
}

function toAudioguideRow(guide: Audioguide, sortOrder: number) {
  return {
    id: guide.id,
    placeId: guide.placeId,
    title: guide.title,
    subtitle: guide.subtitle ?? '',
    duration: guide.duration,
    audioSeconds: Number(guide.audioSeconds || 0),
    audioUrl: guide.audioUrl ?? null,
    coverImage: guide.coverImage ?? '',
    shortSummary: guide.shortSummary ?? '',
    narrativeText: guide.narrativeText ?? '',
    historicalFacts: Array.isArray(guide.historicalFacts) ? guide.historicalFacts : [],
    nextPlaceId: guide.nextPlaceId ?? '',
    nextPlaceReason: guide.nextPlaceReason ?? '',
    sortOrder,
    updatedAt: new Date(),
  };
}

function fromAudioguideRow(row: typeof audioguidesTable.$inferSelect): Audioguide {
  const guide: Audioguide = {
    id: row.id,
    placeId: row.placeId,
    title: row.title,
    subtitle: row.subtitle,
    duration: row.duration,
    audioSeconds: row.audioSeconds,
    coverImage: row.coverImage,
    shortSummary: row.shortSummary,
    narrativeText: row.narrativeText,
    historicalFacts: Array.isArray(row.historicalFacts) ? row.historicalFacts : [],
    nextPlaceId: row.nextPlaceId,
    nextPlaceReason: row.nextPlaceReason,
  };
  if (row.audioUrl) guide.audioUrl = row.audioUrl;
  return guide;
}

function maxTimestampMs(dates: Array<Date | null | undefined>): number {
  let max = 0;
  for (const d of dates) {
    if (d instanceof Date) {
      const t = d.getTime();
      if (t > max) max = t;
    }
  }
  return max;
}

export async function seedDatabaseFromExistingFiles(): Promise<{
  placesCount: number;
  eventsCount: number;
  audioguidesCount: number;
}> {
  try {
    const dataDir = path.join(process.cwd(), 'data');

    const seedPlaces =
      readJsonArrayIfExists<Place>(path.join(dataDir, 'places.json')) || INITIAL_PLACES;
    const seedEvents =
      readJsonArrayIfExists<TouristEvent>(path.join(dataDir, 'events.json')) || INITIAL_EVENTS;
    const seedGuides =
      readJsonArrayIfExists<Audioguide>(path.join(dataDir, 'audioguides.json')) ||
      INITIAL_AUDIOGUIDES;
    const seedConfig =
      readJsonObjectIfExists<SiteConfig>(path.join(dataDir, 'site_config.json')) ||
      DEFAULT_SITE_CONFIG;

    await replaceAllPlaces(seedPlaces);
    await replaceAllEvents(seedEvents);
    await replaceAllAudioguides(seedGuides);
    await saveSiteConfig(seedConfig);

    return {
      placesCount: seedPlaces.length,
      eventsCount: seedEvents.length,
      audioguidesCount: seedGuides.length,
    };
  } catch (error) {
    console.error('[POSTGRES] Failed to seed database:', error);
    throw new Error('Failed to seed database.', { cause: error });
  }
}

export async function markSnapshotVersionSynced(version: string): Promise<void> {
  if (!version) return;
  try {
    const marker = {
      version,
      syncedAt: new Date().toISOString(),
    } as unknown as SiteConfig;

    await db
      .insert(siteConfigTable)
      .values({
        key: SNAPSHOT_SYNC_KEY,
        config: marker,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: siteConfigTable.key,
        set: {
          config: marker,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.warn('[POSTGRES] Failed to persist snapshot sync marker:', error);
  }
}

async function importBundledUploadsToDatabase(): Promise<number> {
  const candidateDirs = [
    path.join(process.cwd(), 'public', 'uploads'),
    path.join(process.cwd(), 'dist', 'uploads'),
  ];
  const seen = new Map<string, string>();
  for (const dir of candidateDirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        const fullPath = path.join(dir, entry);
        if (!seen.has(entry) && fs.statSync(fullPath).isFile()) {
          seen.set(entry, fullPath);
        }
      }
    } catch {
      // Non-fatal
    }
  }

  let imported = 0;
  for (const [filename, fullPath] of seen.entries()) {
    try {
      const buffer = fs.readFileSync(fullPath);
      if (buffer.length === 0) continue;
      await db
        .insert(mediaUploadsTable)
        .values({
          filename,
          mimeType: inferImageMimeType(filename),
          dataBase64: buffer.toString('base64'),
          sizeBytes: buffer.length,
          createdAt: new Date(),
        })
        .onConflictDoNothing({ target: mediaUploadsTable.filename });
      imported += 1;
    } catch (err) {
      console.warn(`[POSTGRES] Skipped media import for ${filename}:`, err);
    }
  }
  return imported;
}

function parseSnapshotTimestamp(version?: string): number {
  if (!version) return 0;
  const match = String(version).match(/^snapshot_(\d+)$/);
  return match ? Number(match[1]) : 0;
}

async function runSnapshotSyncOnce(): Promise<void> {
  const dataDir = path.join(process.cwd(), 'data');
  const diskMeta = readJsonObjectIfExists<SnapshotMeta>(path.join(dataDir, 'snapshot_meta.json'));
  const snapshotMeta: SnapshotMeta | null =
    diskMeta?.version ? diskMeta : ((bundledSnapshotMeta as SnapshotMeta | undefined) ?? null);

  if (!snapshotMeta?.version) return;

  const existingMarkerRows = await db
    .select()
    .from(siteConfigTable)
    .where(eq(siteConfigTable.key, SNAPSHOT_SYNC_KEY));

  const currentSyncedVersion = (
    existingMarkerRows[0]?.config as unknown as { version?: string } | undefined
  )?.version;

  if (
    currentSyncedVersion === snapshotMeta.version ||
    (parseSnapshotTimestamp(currentSyncedVersion) > 0 &&
      parseSnapshotTimestamp(snapshotMeta.version) > 0 &&
      parseSnapshotTimestamp(currentSyncedVersion) >= parseSnapshotTimestamp(snapshotMeta.version))
  ) {
    return;
  }

  // 1. Import all bundled photos into media_uploads (non-destructive)
  const importedMediaCount = await importBundledUploadsToDatabase();

  // 2. Sync places: update all snapshot places while preserving custom prod-only places and non-empty DB photos/maps
  const snapshotPlaces = (
    readJsonArrayIfExists<Place>(path.join(dataDir, 'places.json')) ||
    (Array.isArray(bundledPlaces) && bundledPlaces.length > 0
      ? (bundledPlaces as unknown as Place[])
      : INITIAL_PLACES)
  ).filter((p) => p && p.id && !REMOVED_PLACE_IDS.has(p.id));

  const existingDbRows = await db.select().from(placesTable).orderBy(asc(placesTable.sortOrder));
  const existingDbPlaces = existingDbRows.map(fromPlaceRow);
  const existingById = new Map(existingDbPlaces.map((p) => [p.id, p]));

  const reconciledSnapshotPlaces = snapshotPlaces.map((sp) => {
    const dbMatch = existingById.get(sp.id);
    if (!dbMatch) return sp;
    const next = { ...sp };
    if ((!next.image || next.image.trim() === '') && dbMatch.image && dbMatch.image.trim() !== '') {
      next.image = dbMatch.image;
      next.gallery =
        Array.isArray(dbMatch.gallery) && dbMatch.gallery.length > 0
          ? dbMatch.gallery
          : [dbMatch.image];
      next.photoPendingNote = undefined;
    }
    if (
      (!next.googleMapsUrl || next.googleMapsUrl.trim() === '') &&
      dbMatch.googleMapsUrl &&
      dbMatch.googleMapsUrl.trim() !== ''
    ) {
      next.googleMapsUrl = dbMatch.googleMapsUrl;
    }
    return next;
  });

  const snapshotPlaceIds = new Set(reconciledSnapshotPlaces.map((p) => p.id));
  const extraProdOnlyPlaces = existingDbPlaces.filter(
    (p) => p && p.id && !snapshotPlaceIds.has(p.id) && !REMOVED_PLACE_IDS.has(p.id)
  );

  const mergedPlaces = [...reconciledSnapshotPlaces, ...extraProdOnlyPlaces];
  await replaceAllPlaces(mergedPlaces);

  // 3. Sync events, audioguides, and site config
  const snapshotEvents =
    readJsonArrayIfExists<TouristEvent>(path.join(dataDir, 'events.json')) ||
    (Array.isArray(bundledEvents) && bundledEvents.length > 0
      ? (bundledEvents as unknown as TouristEvent[])
      : INITIAL_EVENTS);
  await replaceAllEvents(snapshotEvents);

  const snapshotGuides =
    readJsonArrayIfExists<Audioguide>(path.join(dataDir, 'audioguides.json')) ||
    (Array.isArray(bundledAudioguides) && bundledAudioguides.length > 0
      ? (bundledAudioguides as unknown as Audioguide[])
      : INITIAL_AUDIOGUIDES);
  await replaceAllAudioguides(snapshotGuides);

  const snapshotConfig =
    readJsonObjectIfExists<SiteConfig>(path.join(dataDir, 'site_config.json')) ||
    (bundledSiteConfig as unknown as SiteConfig) ||
    DEFAULT_SITE_CONFIG;

  const existingDefaultConfigRows = await db
    .select()
    .from(siteConfigTable)
    .where(eq(siteConfigTable.key, 'default'));
  const existingUpdatedMs = existingDefaultConfigRows[0]?.config?.updatedAt
    ? Date.parse(existingDefaultConfigRows[0].config.updatedAt)
    : 0;
  const snapshotUpdatedMs = snapshotConfig?.updatedAt ? Date.parse(snapshotConfig.updatedAt) : 0;

  if (existingDefaultConfigRows.length === 0 || snapshotUpdatedMs >= existingUpdatedMs) {
    await saveSiteConfig(snapshotConfig);
  }

  // 4. Record synced version so this snapshot only applies once per environment
  await markSnapshotVersionSynced(snapshotMeta.version);

  console.log(
    `[POSTGRES] Applied snapshot ${snapshotMeta.version} (${mergedPlaces.length} places, ${importedMediaCount} media files)`
  );
}

export async function syncSnapshotToDatabaseIfNeeded(): Promise<void> {
  if (!snapshotSyncPromise) {
    snapshotSyncPromise = runSnapshotSyncOnce().catch((error) => {
      snapshotSyncPromise = null;
      console.warn('[POSTGRES] Snapshot sync skipped/deferred:', error);
    });
  }
  await snapshotSyncPromise;
}

export async function getAllPlacesWithMeta(): Promise<{
  places: Place[];
  revisionTimestamp: number;
}> {
  try {
    await syncSnapshotToDatabaseIfNeeded();
    let rows = await db.select().from(placesTable).orderBy(asc(placesTable.sortOrder));

    if (rows.length === 0) {
      const dataDir = path.join(process.cwd(), 'data');
      const initialPlaces =
        readJsonArrayIfExists<Place>(path.join(dataDir, 'places.json')) ||
        (Array.isArray(bundledPlaces) && bundledPlaces.length > 0
          ? (bundledPlaces as unknown as Place[])
          : INITIAL_PLACES);
      await replaceAllPlaces(initialPlaces);
      rows = await db.select().from(placesTable).orderBy(asc(placesTable.sortOrder));
    }

    return {
      places: rows.map(fromPlaceRow),
      revisionTimestamp: maxTimestampMs(rows.map((r) => r.updatedAt)),
    };
  } catch (error) {
    console.error('[POSTGRES] Error reading places:', error);
    throw new Error('Failed to load places.', { cause: error });
  }
}

export async function getAllPlaces(): Promise<Place[]> {
  const { places } = await getAllPlacesWithMeta();
  return places;
}

export async function replaceAllPlaces(places: Place[]): Promise<number> {
  try {
    const ids = places.map((p) => p.id).filter(Boolean);

    await db.transaction(async (tx) => {
      if (ids.length === 0) {
        await tx.delete(placesTable);
        return;
      }

      await tx.delete(placesTable).where(notInArray(placesTable.id, ids));

      for (let i = 0; i < places.length; i++) {
        const row = toPlaceRow(places[i], i);
        await tx
          .insert(placesTable)
          .values(row)
          .onConflictDoUpdate({
            target: placesTable.id,
            set: row,
          });
      }
    });

    return places.length;
  } catch (error) {
    console.error('[POSTGRES] Error saving places:', error);
    throw new Error('Failed to save places.', { cause: error });
  }
}

export async function getAllEventsWithMeta(): Promise<{
  events: TouristEvent[];
  revisionTimestamp: number;
}> {
  try {
    await syncSnapshotToDatabaseIfNeeded();
    let rows = await db.select().from(eventsTable).orderBy(asc(eventsTable.sortOrder));

    if (rows.length === 0) {
      const dataDir = path.join(process.cwd(), 'data');
      const seedEvents =
        readJsonArrayIfExists<TouristEvent>(path.join(dataDir, 'events.json')) ||
        (Array.isArray(bundledEvents) && bundledEvents.length > 0
          ? (bundledEvents as unknown as TouristEvent[])
          : INITIAL_EVENTS);
      await replaceAllEvents(seedEvents);
      rows = await db.select().from(eventsTable).orderBy(asc(eventsTable.sortOrder));
    }

    return {
      events: rows.map(fromEventRow),
      revisionTimestamp: maxTimestampMs(rows.map((r) => r.updatedAt)),
    };
  } catch (error) {
    console.error('[POSTGRES] Error reading events:', error);
    throw new Error('Failed to load events.', { cause: error });
  }
}

export async function getAllEvents(): Promise<TouristEvent[] | null> {
  const { events } = await getAllEventsWithMeta();
  return events.length > 0 ? events : null;
}

export async function replaceAllEvents(events: TouristEvent[]): Promise<number> {
  try {
    const ids = events.map((e) => e.id).filter(Boolean);

    await db.transaction(async (tx) => {
      if (ids.length === 0) {
        await tx.delete(eventsTable);
        return;
      }

      await tx.delete(eventsTable).where(notInArray(eventsTable.id, ids));

      for (let i = 0; i < events.length; i++) {
        const row = toEventRow(events[i], i);
        await tx
          .insert(eventsTable)
          .values(row)
          .onConflictDoUpdate({
            target: eventsTable.id,
            set: row,
          });
      }
    });

    return events.length;
  } catch (error) {
    console.error('[POSTGRES] Error saving events:', error);
    throw new Error('Failed to save events.', { cause: error });
  }
}

export async function getAllAudioguidesWithMeta(): Promise<{
  audioguides: Audioguide[];
  revisionTimestamp: number;
}> {
  try {
    await syncSnapshotToDatabaseIfNeeded();
    let rows = await db
      .select()
      .from(audioguidesTable)
      .orderBy(asc(audioguidesTable.sortOrder));

    if (rows.length === 0) {
      const dataDir = path.join(process.cwd(), 'data');
      const seedGuides =
        readJsonArrayIfExists<Audioguide>(path.join(dataDir, 'audioguides.json')) ||
        (Array.isArray(bundledAudioguides) && bundledAudioguides.length > 0
          ? (bundledAudioguides as unknown as Audioguide[])
          : INITIAL_AUDIOGUIDES);
      await replaceAllAudioguides(seedGuides);
      rows = await db
        .select()
        .from(audioguidesTable)
        .orderBy(asc(audioguidesTable.sortOrder));
    }

    return {
      audioguides: rows.map(fromAudioguideRow),
      revisionTimestamp: maxTimestampMs(rows.map((r) => r.updatedAt)),
    };
  } catch (error) {
    console.error('[POSTGRES] Error reading audioguides:', error);
    throw new Error('Failed to load audioguides.', { cause: error });
  }
}

export async function getAllAudioguides(): Promise<Audioguide[] | null> {
  const { audioguides } = await getAllAudioguidesWithMeta();
  return audioguides.length > 0 ? audioguides : null;
}

export async function replaceAllAudioguides(audioguides: Audioguide[]): Promise<number> {
  try {
    const ids = audioguides.map((g) => g.id).filter(Boolean);

    await db.transaction(async (tx) => {
      if (ids.length === 0) {
        await tx.delete(audioguidesTable);
        return;
      }

      await tx.delete(audioguidesTable).where(notInArray(audioguidesTable.id, ids));

      for (let i = 0; i < audioguides.length; i++) {
        const row = toAudioguideRow(audioguides[i], i);
        await tx
          .insert(audioguidesTable)
          .values(row)
          .onConflictDoUpdate({
            target: audioguidesTable.id,
            set: row,
          });
      }
    });

    return audioguides.length;
  } catch (error) {
    console.error('[POSTGRES] Error saving audioguides:', error);
    throw new Error('Failed to save audioguides.', { cause: error });
  }
}

export async function getSiteConfigWithMeta(): Promise<{
  config: SiteConfig | null;
  revisionTimestamp: number;
}> {
  try {
    await syncSnapshotToDatabaseIfNeeded();
    const rows = await db
      .select()
      .from(siteConfigTable)
      .where(eq(siteConfigTable.key, 'default'));

    if (rows.length === 0) {
      const dataDir = path.join(process.cwd(), 'data');
      const seedConfig =
        readJsonObjectIfExists<SiteConfig>(path.join(dataDir, 'site_config.json')) ||
        (bundledSiteConfig as unknown as SiteConfig);
      if (seedConfig) {
        await saveSiteConfig(seedConfig);
        return { config: seedConfig, revisionTimestamp: Date.now() };
      }
      return { config: null, revisionTimestamp: 0 };
    }

    return {
      config: rows[0].config,
      revisionTimestamp: rows[0].updatedAt instanceof Date ? rows[0].updatedAt.getTime() : 0,
    };
  } catch (error) {
    console.error('[POSTGRES] Error reading site config:', error);
    throw new Error('Failed to load site configuration.', { cause: error });
  }
}

export async function getSiteConfig(): Promise<SiteConfig | null> {
  const { config } = await getSiteConfigWithMeta();
  return config;
}

export async function saveSiteConfig(config: SiteConfig): Promise<void> {
  try {
    await db
      .insert(siteConfigTable)
      .values({
        key: 'default',
        config,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: siteConfigTable.key,
        set: {
          config,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('[POSTGRES] Error saving site config:', error);
    throw new Error('Failed to save site configuration.', { cause: error });
  }
}

export async function saveMediaUpload(
  filename: string,
  mimeType: string,
  dataBase64: string,
  sizeBytes: number
): Promise<void> {
  try {
    await db
      .insert(mediaUploadsTable)
      .values({
        filename,
        mimeType,
        dataBase64,
        sizeBytes,
        createdAt: new Date(),
      })
      .onConflictDoUpdate({
        target: mediaUploadsTable.filename,
        set: {
          mimeType,
          dataBase64,
          sizeBytes,
        },
      });
  } catch (error) {
    console.error('[POSTGRES] Error saving media upload:', error);
    throw new Error('Failed to save uploaded media.', { cause: error });
  }
}

export async function getMediaUpload(
  filename: string
): Promise<{ mimeType: string; dataBase64: string } | null> {
  try {
    const rows = await db
      .select()
      .from(mediaUploadsTable)
      .where(eq(mediaUploadsTable.filename, filename));

    if (rows.length === 0) return null;
    return {
      mimeType: rows[0].mimeType,
      dataBase64: rows[0].dataBase64,
    };
  } catch (error) {
    console.error('[POSTGRES] Error reading media upload:', error);
    throw new Error('Failed to load uploaded media.', { cause: error });
  }
}

export interface SiteVisitRecord {
  t: number;
  type: 'visit' | 'section' | 'place_view';
  target?: string;
  label?: string;
  device: 'mobile' | 'desktop';
}

export async function recordSiteVisitEvent(event: SiteVisitRecord): Promise<void> {
  try {
    await db.insert(siteVisitsTable).values({
      eventType: event.type,
      target: event.target ?? null,
      label: event.label ?? null,
      device: event.device,
      createdAt: new Date(event.t),
    });
  } catch (error) {
    console.error('[POSTGRES] Error recording site visit event:', error);
    throw new Error('Failed to record visit event.', { cause: error });
  }
}

export async function getAllSiteVisitEvents(): Promise<SiteVisitRecord[]> {
  try {
    const rows = await db
      .select()
      .from(siteVisitsTable)
      .orderBy(asc(siteVisitsTable.createdAt));

    return rows.map((row) => ({
      t: row.createdAt instanceof Date ? row.createdAt.getTime() : Date.now(),
      type:
        row.eventType === 'section' || row.eventType === 'place_view'
          ? row.eventType
          : 'visit',
      target: row.target ?? undefined,
      label: row.label ?? undefined,
      device: row.device === 'desktop' ? 'desktop' : 'mobile',
    }));
  } catch (error) {
    console.error('[POSTGRES] Error reading site visit events:', error);
    throw new Error('Failed to load visit statistics.', { cause: error });
  }
}

export async function clearSiteVisitEvents(): Promise<void> {
  try {
    await db.delete(siteVisitsTable);
  } catch (error) {
    console.error('[POSTGRES] Error clearing site visit events:', error);
    throw new Error('Failed to clear visit statistics.', { cause: error });
  }
}
