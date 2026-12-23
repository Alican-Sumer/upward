// One Live Activity of a given type at a time: start it, update it in place, end it. Native
// access goes through an injected factory loader so this file has no React Native or native
// imports: everything here is unit-tested with a fake factory (tests/unit/live-activity-*.test.ts).
//
// Every native call is guarded. A missing native module (Expo Go, Android, web, a build without
// expo-widgets), Live Activities turned off in Settings, or an older iOS just make the controller
// report `showing === false`, which is how the workout screen knows to fall back to a local
// rest-over notification.
//
// Remote updates: expo-widgets can give each activity an APNs push token (getPushToken /
// addPushTokenListener) once `enablePushNotifications` is on in its config plugin. It's off, so
// tokens are null and activities only change while the app runs. `onPushToken` below is where a
// server registration would hook in later.

export type DismissalPolicy = 'default' | 'immediate' | { after: Date };

export type Subscription = { remove(): void };

export interface NativeActivity<P> {
  getId(): string;
  update(props: P, staleDate?: Date): Promise<void>;
  end(policy?: DismissalPolicy, props?: P, contentDate?: Date): Promise<void>;
  getPushToken(): Promise<string | null>;
  addPushTokenListener(listener: (event: { activityId: string; pushToken: string }) => void): Subscription;
}

export interface NativeActivityFactory<P> {
  start(props: P, url?: string, staleDate?: Date): NativeActivity<P>;
  getInstances(): NativeActivity<P>[];
}

export type ActivityControllerOptions<P> = {
  /** For log messages. */
  name: string;
  /** Returns the factory, or null when Live Activities can't run here. Called lazily. */
  loadFactory: () => NativeActivityFactory<P> | null;
  /** Opened when the activity is tapped. */
  url?: string;
  now?: () => number;
  warn?: (message: string, error?: unknown) => void;
  /** After a failed start (e.g. Live Activities off), wait this long before trying again. */
  retryMs?: number;
};

const DEFAULT_RETRY_MS = 60 * 1000;

export class ActivityController<P extends object> {
  private instance: NativeActivity<P> | null = null;
  private lastSent: string | null = null;
  private chain: Promise<void> = Promise.resolve();
  private retryAt = 0;
  /** A failed start was already logged since the last reset (Live Activities off: once a workout). */
  private startWarned = false;
  /** The user dismissed this session's activity (an update failed): don't bring it back. */
  private dismissed = false;
  /**
   * The last activity ended with something left showing (WORKOUT SAVED for 15 minutes). The
   * native list no longer includes ended activities, so it's kept here to take down as soon as
   * a new one starts: two cards stacked on the Lock Screen would bury the live one.
   */
  private lingering: NativeActivity<P> | null = null;
  private factoryLoaded = false;
  private factory: NativeActivityFactory<P> | null = null;
  private tokenListeners = new Set<(token: string) => void>();
  private tokenSubscription: Subscription | null = null;

  constructor(private readonly options: ActivityControllerOptions<P>) {}

  private now() {
    return this.options.now?.() ?? Date.now();
  }

  private warn(message: string, error?: unknown) {
    (this.options.warn ?? ((m: string, e?: unknown) => console.warn(m, e)))(
      `[LiveActivity ${this.options.name}] ${message}`,
      error,
    );
  }

  private getFactory() {
    if (!this.factoryLoaded) {
      this.factoryLoaded = true;
      try {
        this.factory = this.options.loadFactory();
      } catch (error) {
        this.warn('unavailable', error);
        this.factory = null;
      }
    }
    return this.factory;
  }

  /** Whether Live Activities of this type can run at all here (native module present). */
  get supported() {
    return this.getFactory() !== null;
  }

  /** An activity is on screen for the current session. */
  get showing() {
    return this.instance !== null;
  }

  get activityId(): string | null {
    try {
      return this.instance?.getId() ?? null;
    } catch {
      return null;
    }
  }

  /** Whether an interaction event's `source` (the ActivityKit id) is this controller's activity. */
  owns(activityId: string | undefined) {
    return !!activityId && activityId === this.activityId;
  }

  /** Runs native work one call at a time, so an end never overtakes an update. */
  private enqueue(task: () => Promise<void>, onError?: (error: unknown) => void) {
    this.chain = this.chain
      .then(task)
      .catch((error) => {
        if (onError) onError(error);
        else this.warn('call failed', error);
      });
    return this.chain;
  }

  private listInstances(factory: NativeActivityFactory<P>) {
    try {
      return factory.getInstances();
    } catch (error) {
      this.warn('could not list activities', error);
      return [];
    }
  }

  /**
   * Shows `props`: starts the activity if none is showing, otherwise updates it (skipped when
   * nothing changed). Returns whether an activity is showing afterwards. Never throws.
   */
  show(props: P, staleDate?: Date): boolean {
    const key = `${JSON.stringify(props)}|${staleDate?.getTime() ?? ''}`;
    const instance = this.instance;
    if (instance) {
      if (key !== this.lastSent) {
        this.lastSent = key;
        this.enqueue(
          () => instance.update(props, staleDate),
          (error) => {
            // Gone (swiped away, or Live Activities turned off): stop for this session.
            this.warn('update failed; treating the activity as dismissed', error);
            if (this.instance === instance) {
              this.instance = null;
              this.lastSent = null;
              this.dismissed = true;
            }
          },
        );
      }
      return true;
    }
    if (this.dismissed || this.now() < this.retryAt) return false;
    const factory = this.getFactory();
    if (!factory) return false;
    // No duplicates: anything of this type still around (from a previous run, a reload, or a
    // crash), and the last one's summary, are ended before the new one starts.
    this.endLingering();
    for (const stray of this.listInstances(factory)) {
      this.enqueue(() => stray.end('immediate'));
    }
    try {
      this.instance = factory.start(props, this.options.url, staleDate);
      this.lastSent = key;
      this.watchPushToken();
      return true;
    } catch (error) {
      if (!this.startWarned) this.warn('could not start', error);
      this.startWarned = true;
      this.retryAt = this.now() + (this.options.retryMs ?? DEFAULT_RETRY_MS);
      return false;
    }
  }

  /** Ends the current activity (optionally showing `finalProps` until it's dismissed). */
  end(policy: DismissalPolicy = 'immediate', finalProps?: P): Promise<void> {
    const instance = this.instance;
    this.instance = null;
    this.lastSent = null;
    this.tokenSubscription?.remove();
    this.tokenSubscription = null;
    if (!instance) return this.chain;
    if (policy !== 'immediate') {
      this.endLingering();
      this.lingering = instance;
    }
    return this.enqueue(() => instance.end(policy, finalProps, new Date(this.now())));
  }

  /** Takes down the last activity's summary, if one is still showing. */
  private endLingering() {
    const lingering = this.lingering;
    this.lingering = null;
    if (lingering) this.enqueue(() => lingering.end('immediate'));
  }

  /** Forget a dismissal / failed start, e.g. when a new workout begins. */
  reset() {
    this.dismissed = false;
    this.retryAt = 0;
    this.startWarned = false;
  }

  /**
   * Ends every activity of this type that isn't the current one: activities left over from a
   * previous launch, a JS reload or a crash. A workout never survives a relaunch, so they're
   * orphans by definition.
   */
  reconcile(): Promise<void> {
    const factory = this.getFactory();
    if (!factory) return this.chain;
    const own = this.activityId;
    for (const activity of this.listInstances(factory)) {
      let id: string | null = null;
      try {
        id = activity.getId();
      } catch {
        id = null;
      }
      if (id !== own) this.enqueue(() => activity.end('immediate'));
    }
    return this.chain;
  }

  /** Settles once the queued native calls are done (for tests and orderly shutdown). */
  flush() {
    return this.chain;
  }

  /**
   * APNs push token for remote updates of the current activity. Only fires when push is enabled
   * in the expo-widgets plugin config (it isn't yet), so today this never calls back.
   */
  onPushToken(listener: (token: string) => void): Subscription {
    this.tokenListeners.add(listener);
    return { remove: () => this.tokenListeners.delete(listener) };
  }

  private watchPushToken() {
    const instance = this.instance;
    if (!instance || this.tokenListeners.size === 0) return;
    try {
      this.tokenSubscription = instance.addPushTokenListener(({ pushToken }) => {
        this.tokenListeners.forEach((listener) => listener(pushToken));
      });
    } catch (error) {
      this.warn('push tokens unavailable', error);
    }
  }
}
