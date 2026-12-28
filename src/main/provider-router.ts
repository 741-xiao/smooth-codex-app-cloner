import type {
  DualChannelRoutePlan,
  ManagedProfile,
  ProviderRoute,
  ProviderRoutePlan,
  SkydiveIntegrationStatus
} from "../shared/types.js";
import { findWindowsCodexAppxDesktopApp, getRuntimePlatform, resolveCodexDesktopApp } from "./paths.js";

/**
 * Resolve a route without ever reading or returning a credential value.
 *
 * The third-party route points to a profile-owned secret reference. The
 * official Skydive route points to the ChatGPT desktop login state and has no
 * provider URL, API key, or bearer token that can be forwarded elsewhere.
 */
export function resolveProviderRoute(profile: ManagedProfile, route: ProviderRoute): ProviderRoutePlan {
  if (route !== "programming" && route !== "skydive") {
    throw new Error(`Unsupported provider route: ${String(route)}`);
  }

  if (route === "programming") {
    if ((profile.auth?.mode ?? "api_key") === "chatgpt_account") {
      throw new Error("The official ChatGPT account profile cannot be routed to a third-party provider.");
    }
    if (profile.provider.type !== "third_party_responses") {
      throw new Error("The programming route requires a third-party Responses provider profile.");
    }

    return {
      route,
      profileId: profile.id,
      transport: "responses",
      providerId: profile.provider.id,
      baseUrl: profile.provider.baseUrl ?? null,
      model: profile.provider.model,
      userDataDir: null,
      credential: {
        kind: "profile_api_key",
        providerId: profile.provider.id
      },
      canDispatch: true,
      reason: "Programming requests use the profile's third-party Responses endpoint."
    };
  }

  if ((profile.auth?.mode ?? "api_key") !== "chatgpt_account" || profile.provider.type !== "official_openai") {
    throw new Error("The Skydive route requires a profile using the official ChatGPT account login mode.");
  }

  return {
    route,
    profileId: profile.id,
    transport: "official_skydive_desktop",
    providerId: null,
    baseUrl: null,
    model: null,
    userDataDir: profile.paths.userDataDir,
    credential: {
      kind: "chatgpt_desktop_login"
    },
    canDispatch: false,
    reason: "OpenAI exposes Skydive through the ChatGPT desktop UI. No official task submission API is published."
  };
}

/**
 * Describe what can be reached through the supported official desktop path.
 * This intentionally does not inspect cookies, local databases, or private
 * IPC channels.
 */
export function getSkydiveIntegrationStatus(): SkydiveIntegrationStatus {
  const platform = getRuntimePlatform();
  const resolved = resolveCodexDesktopApp();
  const appx = platform === "win32" ? findWindowsCodexAppxDesktopApp() : null;
  const clientPath = appx?.executablePath ?? (resolved.source === "missing" ? null : resolved.executablePath);
  const clientDetected = Boolean(clientPath);

  return {
    state: clientDetected ? "desktop_only" : "unavailable",
    platform,
    officialClientDetected: clientDetected,
    officialClientPath: clientPath,
    taskSubmission: "unsupported",
    taskStatusQuery: "unsupported",
    credentialIsolation: "enforced",
    detail: clientDetected
      ? "The official desktop client is available. Select Skydive inside ChatGPT after launch. OpenAI does not publish an external Skydive task or status API."
      : "The official ChatGPT desktop client was not detected. Install it and sign in before using Skydive."
  };
}

export function assertOfficialSkydiveProfile(profile: ManagedProfile): void {
  if ((profile.auth?.mode ?? "api_key") !== "chatgpt_account" || profile.provider.type !== "official_openai") {
    throw new Error("Skydive requires an official ChatGPT account profile. A proxy or subscription credential cannot be used for Skydive.");
  }
}

export function resolveDualChannelRoutes(programmingProfile: ManagedProfile, skydiveProfile: ManagedProfile): DualChannelRoutePlan {
  if (programmingProfile.id === skydiveProfile.id) {
    throw new Error("Dual-channel routing requires separate programming and official ChatGPT profiles.");
  }

  return {
    programming: resolveProviderRoute(programmingProfile, "programming"),
    skydive: resolveProviderRoute(skydiveProfile, "skydive")
  };
}
