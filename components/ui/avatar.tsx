"use client";

import { useState, useCallback, useMemo, useEffect, useReducer } from "react";
import { useQuietState } from "@/hooks/use-quiet-state";
import { cn } from "@/lib/cn";
import { AlertTriangle, HeartHandshake } from "@/components/icons";
import { blackOrWhiteOn } from "@/lib/color-transform";
import { useSettingsStore } from "@/stores/settings-store";
import { useContactStore, getContactPhotoIndex, getSharedContactPhotoIndex, type ContactPhotoRef } from "@/stores/contact-store";
import { useAccountStore } from "@/stores/account-store";
import { generateAvatarColor } from "@/lib/account-utils";
import { useConfig } from "@/hooks/use-config";
import { useContactPhotoSrc } from "@/hooks/use-contact-photo";
import { usePluginAvatar } from "@/hooks/use-plugin-avatar";
import { useAccountPicture } from "@/hooks/use-account-picture";
import { withBasePath } from "@/lib/browser-navigation";
import { IS_LITE } from "@/lib/lite";
import { avatarUrlAllowed, sampleAvatarsAllowed } from "@/lib/outgoing-hosts";
import { senderIconsMayLoad } from "@/lib/third-party-mode";
import { useNoThirdPartyTraffic } from "@/hooks/use-third-party-mode";
import { useFaviconRefreshStore, brandLogosSeen, failedBrandDomains, type NoIconReason } from "@/stores/favicon-refresh-store";
import { useBrandReach } from "@/hooks/use-brand-reach";
import { brandQuery, failedBrandKey } from "@/lib/brand-lookup";
import { getRootDomain } from "@/lib/root-domain";
import { useAuthStore } from "@/stores/auth-store";
import { forgetSharedPicture, rememberSharedPicture, rememberedSharedPicture } from "@/lib/shared-account-picture";
import type { SenderTrustSignal } from "@/lib/sender-trust";
import { domainOf } from "@/lib/email-headers";

const IS_DEV = process.env.NODE_ENV !== "production";

// Personal email domains where the favicon is the mail provider logo, not the sender
const PERSONAL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "live.com",
  "msn.com", "yahoo.com", "yahoo.fr", "yahoo.co.uk", "yahoo.co.jp",
  "aol.com", "icloud.com", "me.com", "mac.com", "mail.com",
  "proton.me", "protonmail.com", "pm.me", "tutanota.com", "tuta.com",
  "zoho.com", "yandex.com", "yandex.ru", "gmx.com", "gmx.net",
  "fastmail.com", "hey.com", "posteo.de", "mailbox.org",
  "example.com", "example.org",
]);

// Freemail domains: anyone can hold an address there, so the domain says
// nothing about the sender and never gets a Brand Logo.
const FREEMAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "outlook.com", "outlook.de", "hotmail.com", "hotmail.de",
  "live.com", "live.de", "msn.com", "yahoo.com", "yahoo.de", "yahoo.fr", "yahoo.co.uk", "yahoo.co.jp",
  "aol.com", "aol.de", "icloud.com", "me.com", "mac.com", "mail.com", "email.de",
  "proton.me", "protonmail.com", "pm.me", "tutanota.com", "tutanota.de", "tuta.com", "tuta.io",
  "zoho.com", "yandex.com", "yandex.ru", "gmx.com", "gmx.net", "gmx.de", "gmx.at", "gmx.ch",
  "web.de", "t-online.de", "freenet.de", "arcor.de", "online.de", "1und1.de", "vodafonemail.de",
  "fastmail.com", "hey.com", "posteo.de", "posteo.net", "mailbox.org", "magenta.de",
  "example.com", "example.org",
]);

// Deterministic hash for an email string
function emailHash(email: string): number {
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    hash = email.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash);
}

// An unspaced Han-character name is usually surname + given name. Compound
// surnames take two characters, so the given name of 司马光 starts at the
// third character, not the second.
const HAN_CHAR = /\p{Script=Han}/u;
const COMPOUND_SURNAMES = new Set([
  "欧阳", "司马", "上官", "诸葛", "东方", "独孤", "南宫", "万俟", "闻人",
  "夏侯", "令狐", "尉迟", "公孙", "长孙", "慕容", "司徒", "司空", "皇甫",
  "宇文", "呼延", "端木", "申屠", "公冶", "太叔", "西门", "鲜于", "闾丘",
  "轩辕", "百里", "拓跋", "澹台", "谷梁",
]);

/**
 * The given-name initials of a Han-script name: Chinese names are written
 * without spaces, so the Western "first letters of the words" rule
 * degenerates to the first two characters of the whole string - the surname
 * plus one character of the given name (王阳明 showed 王阳). What reads
 * naturally there is the given name instead: 王阳明 → 阳明, 陈阳 → 陈阳,
 * 司马光 → 光. Only a name made entirely of Han characters takes this path;
 * anything mixed, Latin, or kana keeps the Western rule.
 *
 * Accepted lengths: 2 (the whole name), 3 (surname + 2-char given name),
 * and 4 only with a known compound surname. Anything longer falls back to
 * the Western rule: the surname/given-name split of a 4+ character Han
 * string is not guessable (Japanese 山田太郎 is 1+3, 高桥和也 is 2+2), so
 * slicing at any fixed point produces a cross-boundary pair that is
 * neither a name nor a surname - worse than the plain leading characters.
 *
 * Known trade-off at 3 characters: Chinese 1+2 is the dominant shape this
 * rule exists for, and Japanese 1+2 (林太郎 → 太郎) cuts the same way, but
 * a Japanese 2+1 name (田中実) slices to 中実, a cross-boundary pair.
 * Script alone cannot tell the languages apart, and a surname dictionary
 * is out of scope, so the majority case wins.
 * Korean names in Hangul are NOT Han script (김 is \p{Script=Hangul}) and
 * never take this path; they keep the Western rule.
 */
function hanGivenName(name: string): string | null {
  const compact = name.replace(/\s+/g, "");
  if (compact.length < 2) return null;
  for (const ch of compact) {
    if (!HAN_CHAR.test(ch)) return null;
  }
  if (compact.length === 2) return compact;
  const compound = COMPOUND_SURNAMES.has(compact.slice(0, 2));
  if (compact.length === 3) return compound ? compact.slice(2, 3) : compact.slice(1, 3);
  if (compact.length === 4 && compound) return compact.slice(2, 4);
  return null;
}

// A display name that is only an address, as many headers and contacts have.
function isAddress(value: string): boolean {
  const v = value.trim();
  return v.includes("@") && !/\s/.test(v);
}

// Fork: a legal form after a comma ("Acme, Inc.", "Müller, GmbH & Co. KG")
// keeps a company name in order instead of reading it surname-first.
const LEGAL_FORM = /^\s*(?:(?:inc|ltd|llc|gmbh|ag|kg|co|corp|plc|e\.?\s?v)\.?|&)(?:\s*(?:(?:inc|ltd|llc|gmbh|ag|kg|co|corp|plc|e\.?\s?v)\.?|&))*\s*$/i;

/**
 * Fork: a display name as its initials read it. Bracketed additions
 * ("(Sales)", "[ext]") are not part of the name, and "Wolf, Daniela" is
 * surname-first, so it reads "DW".
 */
function nameForInitials(name: string): string {
  const cleaned = name.replace(/[([{][^)\]}]*[)\]}]/g, " ").trim();
  const commaParts = cleaned.split(",");
  if (commaParts.length === 2 && commaParts.every((part) => /\p{L}/u.test(part)) && !LEGAL_FORM.test(commaParts[1])) {
    return `${commaParts[1]} ${commaParts[0]}`.trim();
  }
  return cleaned;
}

/**
 * The letters shown when an avatar has no picture. Every avatar in the app
 * takes them from here, so one person gets the same letters everywhere,
 * whether a place knows only their address or passes the address as the name.
 * A name gives its first and last word's first letters, or the first two
 * letters of a single word. Without a real name, the part of the address
 * before the @ is read as one, split at dots, dashes, underscores and plus
 * signs: "max.mustermann@" gives "MM", "xaver@" gives "XA".
 */
export function avatarInitials(name?: string, email?: string): string {
  const realName = name && !isAddress(name) ? nameForInitials(name) : "";
  const address = (email?.trim() || (name && isAddress(name) ? name.trim() : ""));
  const source = realName || (address.split("@")[0] ?? "").split(/[._+-]+/).filter(Boolean).join(" ");
  if (!source) return "?";
  const han = hanGivenName(source);
  if (han) return han;
  const words = source
    .split(/\s+/)
    .map((p) => p.replace(/^[^\p{L}\p{N}]+/u, ""))
    .filter((p) => p.length > 0);
  // Fork: a trailing number or code ("Team 3") is no initial when there are words.
  const lettered = words.filter((p) => /^\p{L}/u.test(p));
  const parts = lettered.length > 0 ? lettered : words;
  if (parts.length >= 2) {
    return `${Array.from(parts[0])[0]}${Array.from(parts[parts.length - 1])[0]}`.toUpperCase();
  }
  if (parts.length === 1) {
    return Array.from(parts[0]).slice(0, 2).join("").toUpperCase();
  }
  return Array.from(source).slice(0, 2).join("").toUpperCase();
}

/**
 * The background behind the initials: picked from the address, so a person
 * has one colour whether or not a place knows their name. Only without an
 * address does the name pick it.
 */
export function avatarColor(name?: string, email?: string): string {
  const key = email?.trim().toLowerCase() || (name && isAddress(name) ? name.trim().toLowerCase() : name?.trim()) || "";
  return generateAvatarColor(key);
}

// Dev-only: common first names to infer gender for demo portrait selection
const FEMALE_NAMES: Set<string> = IS_DEV ? new Set([
  "alice", "emily", "sarah", "priya", "carol", "anna", "maria", "emma", "olivia",
  "sophia", "isabella", "mia", "charlotte", "amelia", "harper", "ella", "grace",
  "chloe", "luna", "lily", "zoey", "hannah", "nora", "riley", "elena", "maya",
  "claire", "victoria", "natalie", "rachel", "jessica", "jennifer", "lisa",
  "karen", "nancy", "betty", "sandra", "ashley", "margaret", "dorothy",
  "julia", "laura", "susan", "andrea", "diana", "marie", "sophie",
]) : new Set();

const MALE_NAMES: Set<string> = IS_DEV ? new Set([
  "bob", "marcus", "alex", "david", "james", "john", "robert", "michael",
  "william", "richard", "joseph", "thomas", "charles", "daniel", "matthew",
  "anthony", "mark", "steven", "paul", "andrew", "kevin", "brian", "george",
  "timothy", "jason", "ryan", "jacob", "gary", "eric", "peter", "frank",
  "samuel", "benjamin", "henry", "patrick", "jack", "noah", "liam", "oliver",
  "lucas", "ethan", "mason", "logan", "leo", "max", "oscar", "hugo",
]) : new Set();

function inferGender(name: string | undefined, hash: number): "women" | "men" {
  if (name) {
    const firstName = name.trim().split(/\s+/)[0].toLowerCase();
    if (FEMALE_NAMES.has(firstName)) return "women";
    if (MALE_NAMES.has(firstName)) return "men";
  }
  return hash % 2 === 0 ? "women" : "men";
}

// Dev-only: custom avatar URLs for specific demo senders
const CUSTOM_AVATARS: Record<string, string> = IS_DEV ? {
  "newsletter@launchweekly.com": "https://img.freepik.com/premium-vector/swoosh-letter-lw-logo-design-business-company-identity-water-wave-lw-logo-with-modern-trendy_754537-799.jpg?w=360",
  "hello@launchpad.example": "https://img.freepik.com/premium-vector/swoosh-letter-lw-logo-design-business-company-identity-water-wave-lw-logo-with-modern-trendy_754537-799.jpg?w=360",
  "news@techdigest.example": "https://img.freepik.com/premium-vector/technology-letter-t-logo-design-template_125964-1249.jpg?w=360",
  "alice@example.com": "https://randomuser.me/api/portraits/thumb/women/44.jpg",
  "bob@example.org": "https://randomuser.me/api/portraits/thumb/men/32.jpg",
  "carol@example.com": "https://randomuser.me/api/portraits/thumb/women/68.jpg",
} : {};

// Mock-server-only: for personal-domain emails, deterministically pick a randomuser.me portrait.
// Returns null for ~30% of addresses so not everyone has a photo.
function getProfilePictureUrl(email: string, domain: string, devMode: boolean, name?: string): string | null {
  if (!devMode || !sampleAvatarsAllowed()) return null;
  if (!PERSONAL_DOMAINS.has(domain)) return null;
  const h = emailHash(email);
  if (h % 10 < 3) return null; // ~30% get no photo
  const gender = inferGender(name, h);
  const id = h % 100;
  return `https://randomuser.me/api/portraits/thumb/${gender}/${id}.jpg`;
}

interface AvatarProps {
  name?: string;
  email?: string;
  /**
   * The photo of the contact this avatar stands for (see getContactPhotoRef).
   * Left undefined, the email is looked up among the contacts; null means the
   * contact has no photo, so no other card's photo is borrowed.
   */
  contactPhoto?: ContactPhotoRef | null;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** When true, suppress all image sources (brand logos, plugin avatars, profile pics, contact photos) and render initials only. */
  disableImages?: boolean;
  /** When true, never show the domain's Brand Logo. Use for the user's own account avatar where the mail-provider logo is not meaningful. */
  disableFavicon?: boolean;
  /** Background color used when no image source resolves. Overrides the hash-based default. */
  fallbackColor?: string;
  /**
   * The message's sender check failed (see useSenderWarning): show a warning
   * shield with this label instead of any image or the initials, so a forged
   * From doesn't get the real sender's logo or photo (#1439).
   */
  senderWarning?: string;
  /**
   * The From domain of a message that passed DMARC for it (see
   * brandIndicatorDomain): its BIMI logo, when it publishes one, comes before
   * every source but a contact photo.
   */
  brandDomain?: string;
  /**
   * The message's remote content may load, so `brandDomain` itself may be
   * looked up. Without it the logo comes from its organisational domain
   * (lib/brand-lookup.ts).
   */
  brandExact?: boolean;
  /** Tooltip title. Defaults to `name || email`; pass `null` to omit the attribute. */
  title?: string | null;
  /** Prefer shared contact cards over personal ones when resolving an email's photo. */
  preferSharedContact?: boolean;
  /**
   * What the message says about the sender as a Trusted Sender (see
   * `senderTrustSignal`): a handshake badge for `trusted`, a red warning badge for
   * `impersonated`.
   */
  senderTrust?: SenderTrustSignal;
  /** Tooltip for the sender-trust badge; the caller translates it. */
  senderTrustLabel?: string;
}

export function Avatar({ name, email, contactPhoto, size = "md", className, disableImages = false, disableFavicon = false, fallbackColor, senderWarning, brandDomain, brandExact = false, title, preferSharedContact = false, senderTrust = null, senderTrustLabel }: AvatarProps) {
  // After a sender icon didn't show: which ones to skip is in failedBrandDomains.
  const [, drawAgain] = useReducer((n: number) => n + 1, 0);
  // A plugin's picture (Gravatar and the like): remembered, asked for while
  // shown, never waited for (hooks/use-plugin-avatar.ts).
  const pluginAvatarUrl = usePluginAvatar(email, name, disableImages);
  // The plugin picture that would not load: the next source shows instead.
  const [failedPluginAvatar, setFailedPluginAvatar] = useQuietState<string | null>(null);
  // A contact photo that downloaded but would not render (an SVG made inert,
  // corrupt bytes) falls through to the next source instead of an empty circle.
  const [failedContactPhoto, setFailedContactPhoto] = useState<string | null>(null);
  const senderBimiLogos = useSettingsStore((s) => s.senderBimiLogos);
  const faviconRefreshedAt = useFaviconRefreshStore((s) => s.refreshedAt);
  const contacts = useContactStore((s) => s.contacts);
  // The server's contacts are in: they alone decide a shared account's picture then.
  const contactsSettled = useContactStore((s) => s.contactsLoaded && !s.error);
  // A signed-in account's own address keeps the colour it has in the account
  // switcher, and shows the photo its identity provider gave (#2118).
  const account = useAccountStore((s) => {
    const key = email?.trim().toLowerCase();
    if (!key) return undefined;
    return s.accounts.find((a) => (a.email || a.username || "").trim().toLowerCase() === key);
  });
  const accountColor = account?.avatarColor;
  const accountPicture = useAccountPicture(account, disableImages);
  const [failedAccountPicture, setFailedAccountPicture] = useQuietState<string | null>(null);
  const { devMode } = useConfig();
  // Re-render when the config arrives: until then nothing outside is asked (#903).
  useNoThirdPartyTraffic();

  // The caller's contact photo, else the photo of a contact with this address.
  const photoRef = useMemo(() => {
    if (disableImages) return null;
    if (contactPhoto !== undefined) return contactPhoto;
    if (!email) return null;
    const index = preferSharedContact ? getSharedContactPhotoIndex(contacts) : getContactPhotoIndex(contacts);
    return index.get(email.toLowerCase()) ?? null;
  }, [disableImages, contactPhoto, email, contacts, preferSharedContact]);
  const { src: contactPhotoSrc, observe } = useContactPhotoSrc(photoRef);
  const resolvedContactPhoto = contactPhotoSrc && contactPhotoSrc !== failedContactPhoto && avatarUrlAllowed(contactPhotoSrc) ? contactPhotoSrc : undefined;

  // A shared account in the sidebar: the picture it showed on the last visit
  // stands in until the contacts arrive (lib/shared-account-picture.ts).
  const pictureLogin = useAuthStore((s) => (preferSharedContact ? s.activeAccountId : null));
  const sharedEmail = preferSharedContact && !disableImages && contactPhoto === undefined && email ? email.trim().toLowerCase() : null;
  const rememberedPicture = useMemo(
    () => (sharedEmail && pictureLogin && !(contactsSettled && !photoRef) ? rememberedSharedPicture(pictureLogin, sharedEmail) : undefined),
    [sharedEmail, pictureLogin, contactsSettled, photoRef],
  );
  const sharedStandIn = !resolvedContactPhoto && rememberedPicture && rememberedPicture !== failedContactPhoto && avatarUrlAllowed(rememberedPicture)
    ? rememberedPicture
    : undefined;
  useEffect(() => {
    if (!sharedEmail || !pictureLogin || !contactsSettled) return;
    if (resolvedContactPhoto) void rememberSharedPicture(pictureLogin, sharedEmail, resolvedContactPhoto);
    else if (!photoRef) forgetSharedPicture(pictureLogin, sharedEmail);
  }, [sharedEmail, pictureLogin, contactsSettled, resolvedContactPhoto, photoRef]);

  // Read the domain the way the DMARC check does (after the last "@"), so
  // "x@paypal.com@evil.com" passing DMARC for evil.com is evil.com throughout.
  const domain = email ? domainOf(email) : undefined;
  // The registrable domain decides freemail (mail.gmx.net is still gmx.net).
  const rootDomain = domain ? getRootDomain(domain) : undefined;


  const sizeClasses = {
    sm: "w-8 h-8 text-xs",
    md: "w-10 h-10 text-sm",
    lg: "w-12 h-12 text-base",
  };
  const warningIconClasses = {
    sm: "w-4 h-4",
    md: "w-5 h-5",
    lg: "w-6 h-6",
  };

  const profilePic = email && domain ? getProfilePictureUrl(email, domain, devMode, name) : null;
  // Priority: contact photo > identity provider photo > Brand Logo > plugin avatar (e.g. Gravatar) > custom avatar > profile picture > initials.
  // There is no favicon fallback: an image the sender's own website serves
  // proves nothing about the sender (docs/adr/0001).
  // The user's own contact card photo stays first: it is the one they chose here.
  const resolvedAccountPicture = accountPicture && accountPicture !== failedAccountPicture && avatarUrlAllowed(accountPicture) ? accountPicture : null;
  const customAvatar = devMode && email && sampleAvatarsAllowed() ? CUSTOM_AVATARS[email.toLowerCase()] : null;
  // Gravatar and the like are outside hosts: initials instead in the no-third-party mode.
  const pluginAvatar = !pluginAvatarUrl || pluginAvatarUrl === failedPluginAvatar || !avatarUrlAllowed(pluginAvatarUrl) ? null : pluginAvatarUrl;
  // Brand Logos (CONTEXT.md) come from /api/bimi under the outgoing-host
  // switches and their own setting: a logo a verified mark certificate backs,
  // or for a Trusted Sender the picture the domain's BIMI record points at.
  // Only for the address shown: a thread row may show another participant
  // than the message whose DMARC pass named the domain. Never for a freemail
  // domain. A domain without a logo for others may still have one for a
  // Trusted Sender, so their failures are remembered apart.
  const brandReach = useBrandReach(brandDomain, brandExact);
  const trustedBrand = senderTrust === "trusted";
  const brandKey = brandDomain ? `${brandDomain}${trustedBrand ? "#trusted" : ""}` : undefined;
  const showBrand =
    !IS_LITE && senderIconsMayLoad() && senderBimiLogos && !disableFavicon && !!brandKey && domain === brandDomain
    && !!rootDomain && !FREEMAIL_DOMAINS.has(rootDomain) && !failedBrandDomains.has(brandKey)
    && !failedBrandDomains.has(failedBrandKey(brandKey, brandReach));
  const brandSrc = showBrand
    ? withBasePath(`/api/bimi?${brandQuery(brandDomain!, brandReach)}${trustedBrand ? "&trusted=1" : ""}${faviconRefreshedAt ? `&v=${faviconRefreshedAt}` : ""}`)
    : null;
  const photoSrc = resolvedContactPhoto || sharedStandIn || resolvedAccountPicture || brandSrc || pluginAvatar || customAvatar || profilePic || null;
  const imgSrc = disableImages ? null : photoSrc;
  const isBrand = imgSrc !== null && imgSrc === brandSrc;
  // Badges sit on the edge, so the circle must not clip them; the image clips itself.
  const badge = senderTrust === "impersonated" || senderTrust === "trusted" ? senderTrust : null;

  // `reason` matters for a sender icon: a server that says there is none is
  // believed on later visits too, one that says "not now" is asked again soon.
  const handleImgError = useCallback((reason: NoIconReason = "failed") => {
    if (resolvedContactPhoto && imgSrc === resolvedContactPhoto) {
      setFailedContactPhoto(resolvedContactPhoto);
      return;
    }
    if (sharedStandIn && imgSrc === sharedStandIn) {
      setFailedContactPhoto(sharedStandIn);
      if (pictureLogin && sharedEmail) forgetSharedPicture(pictureLogin, sharedEmail);
      return;
    }
    if (resolvedAccountPicture && imgSrc === resolvedAccountPicture) {
      setFailedAccountPicture(resolvedAccountPicture);
      return;
    }
    if (brandSrc && brandDomain && brandKey && imgSrc === brandSrc) {
      // The server has the domain's own logo no more: its answer was the organisational domain's.
      const gone = brandReach === "known" && reason === "none";
      failedBrandDomains.add(failedBrandKey(brandKey, gone ? "organisation" : brandReach), reason);
      if (gone) brandLogosSeen.delete(brandDomain);
      drawAgain();
      return;
    }
    // If the plugin avatar just failed, mark it and fall through to the next source
    if (pluginAvatar && imgSrc === pluginAvatar) {
      setFailedPluginAvatar(pluginAvatar);
    }
  }, [imgSrc, pluginAvatar, resolvedContactPhoto, sharedStandIn, pictureLogin, sharedEmail, resolvedAccountPicture, brandSrc, brandDomain, brandKey, brandReach, setFailedPluginAvatar, setFailedAccountPicture]);

  // A sender icon is drawn only once it loaded and is a real icon: until
  // then the initials show, never an empty white circle. Other pictures
  // show at once, as before.
  const waitsForLoad = isBrand;
  // The icon lies over the initials and is made visible on the element
  // itself (data-loaded), not through state: a screen of rows whose icons
  // arrive one by one costs no render pass.
  const settleIcon = useCallback((img: HTMLImageElement) => {
    // /api/favicon and /api/bimi return a 1x1 transparent PNG (HTTP 200)
    // when there is no icon, to avoid spamming the DevTools console with
    // 404s, and a 1x2 one when they couldn't look now. Detect those by
    // their size and fall through.
    if (img.naturalWidth <= 1) {
      handleImgError(img.naturalHeight > 1 ? "not-now" : "none");
      return;
    }
    img.setAttribute("data-loaded", "");
    if (isBrand && brandDomain && brandReach === "exact") brandLogosSeen.add(brandDomain);
  }, [handleImgError, isBrand, brandDomain, brandReach]);
  // An icon already in the browser's memory is complete as soon as it is
  // made: shown in the same frame, without the initials first.
  const checkCached = useCallback((img: HTMLImageElement | null) => {
    if (!img || !waitsForLoad || !img.complete || img.naturalWidth === 0) return;
    settleIcon(img);
  }, [waitsForLoad, settleIcon]);

  const initialsBackground = fallbackColor ?? accountColor ?? avatarColor(name, email);

  if (senderWarning) {
    return (
      <div
        className={cn(
          "rounded-full flex items-center justify-center overflow-hidden bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300",
          sizeClasses[size],
          className
        )}
        title={`${name || email || ""} (${senderWarning})`}
        data-avatar=""
        data-sender-warning=""
      >
        <AlertTriangle className={warningIconClasses[size]} aria-hidden />
      </div>
    );
  }

  // A photo replaces the initials; a sender icon covers them once it has loaded.
  const imgShown = !!imgSrc && !waitsForLoad;
  return (
    <div
      ref={observe}
      data-avatar=""
      className={cn(
        "rounded-full flex items-center justify-center font-semibold text-white",
        badge ? "relative" : "overflow-hidden",
        waitsForLoad && "relative",
        badge === "impersonated" && "ring-2 ring-red-600 dark:ring-red-500",
        sizeClasses[size],
        className
      )}
      style={{
        backgroundColor: imgShown ? "transparent" : initialsBackground,
        color: imgShown ? undefined : blackOrWhiteOn(initialsBackground),
      }}
      title={title === null ? undefined : (title ?? (name || email))}
    >
      {!imgShown && avatarInitials(name, email)}
      {imgSrc && (
        <img
          // One element for a domain's logo: when the domain itself may be asked
          // after all, the logo on screen stays until the new one has loaded.
          key={isBrand ? `brand:${brandDomain}` : imgSrc}
          ref={checkCached}
          src={imgSrc}
          alt=""
          // Over the initials, on white, and not drawn until it has loaded.
          className={waitsForLoad ? "absolute inset-0 w-full h-full object-cover rounded-full bg-white opacity-0 data-[loaded]:opacity-100" : "w-full h-full object-cover rounded-full"}
          // A row dragged by its avatar drags the row, never the image file
          // (Firefox takes the deepest draggable element).
          draggable={false}
          onError={() => handleImgError()}
          onLoad={(e) => {
            if (waitsForLoad) settleIcon(e.currentTarget);
          }}
        />
      )}
      {badge && (
        // Trusted: the reader trusts this exact address and the message passed
        // its sender check - a handshake, not a check mark, so it can't read
        // as "verified by the platform". Impersonated: a trusted address in
        // From, but the message failed its check.
        <span
          role="img"
          aria-label={senderTrustLabel}
          title={senderTrustLabel}
          data-testid={badge === "trusted" ? "trusted-mark" : "impersonation-mark"}
          className={cn(
            "absolute -bottom-0.5 -end-0.5 w-[46%] h-[46%] rounded-full flex items-center justify-center ring-2 ring-background",
            badge === "trusted" ? "bg-primary text-primary-foreground" : "bg-red-600 text-white",
          )}
        >
          {badge === "trusted"
            ? <HeartHandshake aria-hidden className="w-[72%] h-[72%]" strokeWidth={2.25} />
            : <AlertTriangle aria-hidden className="w-[66%] h-[66%]" strokeWidth={2.5} />}
        </span>
      )}
    </div>
  );
}