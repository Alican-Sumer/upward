// In-app sheets for Discover's moderation and post management: the "•••" menus on posts and
// profiles, reporting, blocking, and editing or deleting your own post. Every step happens in
// the same sheet, so nothing ever falls back to a system alert.

import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { followKeyboard, useKeyboardChanges } from '../common/useKeyboardLift';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  blockUser,
  deletePost,
  MAX_CAPTION,
  MAX_REPORT_DETAIL,
  REPORT_REASONS,
  type ReportReason,
  type ReportTarget,
  reportContent,
  unblockUser,
  updatePost,
  type Visibility,
  BlockedTextError,
} from '../../backend/social';
import { BrandFill } from '../common/BrandFill';
import { CheckIcon } from '../common/icons';
import { deleteHaptic, HapticPressable, successHaptic } from '../common/HapticPressable';
import { useTheme, useThemedStyles } from '../providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';
import { useReducedMotion } from '../../useReducedMotion';

const MAX_FONT_SCALE = 1.2;

/** What a post menu needs to know about the post. */
export type SheetPost = {
  id: string;
  ownerUid: string;
  ownerName: string;
  caption?: string;
  visibility: Visibility;
};

// --- The sheet itself -------------------------------------------------------------------------

/** A bottom sheet over a dimmed screen. Tapping outside closes it. */
function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [rise] = useState(() => new Animated.Value(0));
  // Rides up with the keyboard (it already sits above the home indicator, so less that).
  const [lift] = useState(() => new Animated.Value(0));
  useKeyboardChanges(({ height, duration }) =>
    followKeyboard(lift, height > 0 && visible ? -Math.max(0, height - insets.bottom) : 0, duration),
  );

  useEffect(() => {
    if (!visible) return;
    lift.setValue(0);
    rise.setValue(0);
    Animated.timing(rise, {
      toValue: 1,
      duration: reduced ? 0 : 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [visible, rise, reduced, lift]);

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={onClose}>
          <View style={styles.scrim} />
        </Pressable>
        <Animated.View
          accessibilityViewIsModal
          style={[
            styles.panel,
            { paddingBottom: insets.bottom + 16 },
            {
              transform: [
                {
                  translateY: Animated.add(
                    rise.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }),
                    lift,
                  ),
                },
              ],
            },
          ]}
        >
          <View style={styles.grabber} />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

type Option = { label: string; a11y?: string; danger?: boolean; onPress: () => void };

function Menu({ title, options, onClose }: { title?: string; options: Option[]; onClose: () => void }) {
  const styles = useStyles();
  return (
    <View>
      {title ? (
        <Text style={styles.menuTitle} numberOfLines={1} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {title}
        </Text>
      ) : null}
      <View style={styles.menu}>
        {options.map((option, index) => (
          <HapticPressable
            key={option.label}
            accessibilityRole="button"
            accessibilityLabel={option.a11y ?? option.label}
            onPress={option.onPress}
            style={({ pressed }) => [
              styles.menuRow,
              index > 0 && styles.menuDivider,
              pressed && styles.rowPressed,
            ]}
          >
            <Text
              style={[styles.menuText, option.danger && styles.dangerText]}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            >
              {option.label}
            </Text>
          </HapticPressable>
        ))}
      </View>
      <GhostButton label="Cancel" onPress={onClose} />
    </View>
  );
}

function Header({ title, detail }: { title: string; detail?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {title}
      </Text>
      {detail ? (
        <Text style={styles.detail} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {detail}
        </Text>
      ) : null}
    </View>
  );
}

function PrimaryButton({
  label,
  a11y,
  danger,
  disabled,
  busy,
  onPress,
}: {
  label: string;
  a11y?: string;
  danger?: boolean;
  disabled?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const off = disabled || busy;
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      disabled={off}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        danger && styles.primaryDanger,
        disabled && styles.primaryDisabled,
        pressed && styles.primaryPressed,
      ]}
    >
      {!danger && <BrandFill style={StyleSheet.absoluteFill} />}
      {busy ? (
        <ActivityIndicator color={colors.onPrimary} />
      ) : (
        <Text style={styles.primaryText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
          {label}
        </Text>
      )}
    </HapticPressable>
  );
}

function GhostButton({ label, a11y, onPress }: { label: string; a11y?: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <HapticPressable
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      onPress={onPress}
      style={({ pressed }) => [styles.ghost, pressed && styles.rowPressed]}
    >
      <Text style={styles.ghostText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {label}
      </Text>
    </HapticPressable>
  );
}

function ErrorText({ message }: { message: string | null }) {
  const styles = useStyles();
  if (!message) return null;
  return (
    <Text accessibilityRole="alert" style={styles.error} maxFontSizeMultiplier={MAX_FONT_SCALE}>
      {message}
    </Text>
  );
}

/** A destructive step: what will happen, a red button to do it, and a way back. */
function Confirm({
  title,
  detail,
  confirmLabel,
  confirmA11y,
  cancelLabel,
  run,
  onDone,
  onCancel,
}: {
  title: string;
  detail: string;
  confirmLabel: string;
  confirmA11y: string;
  cancelLabel: string;
  run: () => Promise<unknown>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      await run();
      deleteHaptic();
      onDone();
    } catch (cause) {
      console.warn(`${confirmLabel} failed`, cause);
      setError('That didn’t go through. Please try again.');
      setBusy(false);
    }
  };
  return (
    <View>
      <Header title={title} detail={detail} />
      <ErrorText message={error} />
      <PrimaryButton label={confirmLabel} a11y={confirmA11y} danger busy={busy} onPress={() => void go()} />
      <GhostButton label={cancelLabel} onPress={onCancel} />
    </View>
  );
}

// --- Reporting ----------------------------------------------------------------------------------

function ReportForm({
  myUid,
  target,
  what,
  onClose,
}: {
  myUid: string;
  target: ReportTarget;
  /** "post", "comment" or the person's name, as in "Report <what>". */
  what: string;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (sent) {
    return (
      <View>
        <View style={styles.thanksMark}>
          <BrandFill style={StyleSheet.absoluteFill} />
          <CheckIcon color={colors.onPrimary} size={22} />
        </View>
        <Header
          title="Thanks, we’ll review it"
          detail="We review every report within 24 hours, remove violating content, and ban offending accounts."
        />
        <PrimaryButton label="Done" a11y="Done" onPress={onClose} />
      </View>
    );
  }

  const send = async () => {
    if (!reason) return;
    setBusy(true);
    setError(null);
    try {
      await reportContent(myUid, target, reason, detail);
      successHaptic();
      setSent(true);
    } catch (cause) {
      console.warn('Could not send the report', cause);
      setError('Your report didn’t send. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View>
      <Header title={`Report ${what}`} detail="Why are you reporting this?" />
      <View style={styles.menu} accessibilityRole="radiogroup">
        {REPORT_REASONS.map((option, index) => {
          const selected = option.id === reason;
          return (
            <HapticPressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setReason(option.id)}
              style={({ pressed }) => [
                styles.menuRow,
                styles.reasonRow,
                index > 0 && styles.menuDivider,
                pressed && styles.rowPressed,
              ]}
            >
              <Text style={styles.menuText} maxFontSizeMultiplier={MAX_FONT_SCALE}>
                {option.label}
              </Text>
              <View style={[styles.radio, selected && styles.radioOn]}>
                {selected && <View style={styles.radioDot} />}
              </View>
            </HapticPressable>
          );
        })}
      </View>
      <TextInput
        value={detail}
        onChangeText={setDetail}
        placeholder="Add details (optional)"
        placeholderTextColor={colors.iconFaint}
        maxLength={MAX_REPORT_DETAIL}
        multiline
        accessibilityLabel="Report details"
        style={[styles.input, styles.inputShort]}
      />
      <ErrorText message={error} />
      <PrimaryButton
        label="Send report"
        disabled={!reason}
        busy={busy}
        onPress={() => void send()}
      />
      <GhostButton label="Cancel" onPress={onClose} />
    </View>
  );
}

/** Report one comment (or anything else) straight away, with no menu first. */
export function ReportSheet({
  myUid,
  target,
  what,
  onClose,
}: {
  myUid: string;
  /** Null hides the sheet. */
  target: ReportTarget | null;
  what: string;
  onClose: () => void;
}) {
  return (
    <Sheet visible={!!target} onClose={onClose}>
      {target && (
        <ReportForm
          key={JSON.stringify(target)}
          myUid={myUid}
          target={target}
          what={what}
          onClose={onClose}
        />
      )}
    </Sheet>
  );
}

// --- Posts --------------------------------------------------------------------------------------

function EditPostForm({ post, onClose }: { post: SheetPost; onClose: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const [caption, setCaption] = useState(post.caption ?? '');
  const [visibility, setVisibility] = useState<Visibility>(post.visibility);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const changed = caption.trim() !== (post.caption ?? '').trim() || visibility !== post.visibility;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await updatePost(post.id, { caption, visibility });
      onClose();
    } catch (cause) {
      console.warn('Could not save the post', cause);
      setError(cause instanceof BlockedTextError ? cause.message : 'Your changes didn’t save. Please try again.');
      setBusy(false);
    }
  };

  return (
    <View>
      <Header title="Edit post" />
      <TextInput
        value={caption}
        onChangeText={setCaption}
        placeholder="Add a caption"
        placeholderTextColor={colors.iconFaint}
        maxLength={MAX_CAPTION}
        multiline
        autoFocus
        accessibilityLabel="Caption"
        style={styles.input}
      />
      <Text style={styles.counter} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        {caption.length}/{MAX_CAPTION}
      </Text>
      <Text style={styles.label} maxFontSizeMultiplier={MAX_FONT_SCALE}>
        Who can see it
      </Text>
      <View style={styles.segment} accessibilityRole="radiogroup">
        {(
          [
            { id: 'followers', label: 'Followers' },
            { id: 'public', label: 'Everyone' },
          ] as const
        ).map((option) => {
          const selected = option.id === visibility;
          return (
            <HapticPressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => setVisibility(option.id)}
              style={[styles.segmentOption, selected && styles.segmentOptionOn]}
            >
              {selected && <BrandFill style={StyleSheet.absoluteFill} />}
              <Text
                style={[styles.segmentText, selected && styles.segmentTextOn]}
                maxFontSizeMultiplier={MAX_FONT_SCALE}
              >
                {option.label}
              </Text>
            </HapticPressable>
          );
        })}
      </View>
      <ErrorText message={error} />
      <PrimaryButton label="Save" a11y="Save post" disabled={!changed} busy={busy} onPress={() => void save()} />
      <GhostButton label="Cancel" onPress={onClose} />
    </View>
  );
}

function PostOptions({
  post,
  myUid,
  onClose,
  onDeleted,
}: {
  post: SheetPost;
  myUid: string;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const [step, setStep] = useState<'menu' | 'edit' | 'delete' | 'report'>('menu');
  const mine = post.ownerUid === myUid;

  if (step === 'edit') return <EditPostForm post={post} onClose={onClose} />;
  if (step === 'delete') {
    return (
      <Confirm
        title="Delete this post?"
        detail="It comes off Discover for everyone, with its kudos and comments. Your workout stays in your history."
        confirmLabel="Delete"
        confirmA11y="Confirm delete post"
        cancelLabel="Keep post"
        run={() => deletePost(post.id)}
        onDone={() => {
          onClose();
          onDeleted?.();
        }}
        onCancel={() => setStep('menu')}
      />
    );
  }
  if (step === 'report') {
    return (
      <ReportForm
        myUid={myUid}
        target={{ kind: 'post', targetUid: post.ownerUid, postId: post.id }}
        what="post"
        onClose={onClose}
      />
    );
  }
  return (
    <Menu
      title={mine ? 'Your post' : `${post.ownerName}’s post`}
      onClose={onClose}
      options={
        mine
          ? [
              { label: 'Edit post', onPress: () => setStep('edit') },
              { label: 'Delete post', danger: true, onPress: () => setStep('delete') },
            ]
          : [{ label: 'Report post', danger: true, onPress: () => setStep('report') }]
      }
    />
  );
}

/**
 * The "•••" menu for a post: Edit and Delete on your own, Report on anyone else's.
 * `post` null hides it.
 */
export function PostOptionsSheet({
  post,
  myUid,
  onClose,
  onDeleted,
}: {
  post: SheetPost | null;
  myUid: string;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  return (
    <Sheet visible={!!post} onClose={onClose}>
      {post && <PostOptions key={post.id} post={post} myUid={myUid} onClose={onClose} onDeleted={onDeleted} />}
    </Sheet>
  );
}

/**
 * A plain "•••" menu in the same sheet: a title, the options and Cancel. Options close the sheet
 * themselves when they need to (for example to open a confirmation). `visible` false hides it.
 */
export function OptionsSheet({
  visible,
  title,
  options,
  onClose,
}: {
  visible: boolean;
  title?: string;
  options: Option[];
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {visible && <Menu title={title} options={options} onClose={onClose} />}
    </Sheet>
  );
}

// --- People -------------------------------------------------------------------------------------

function ProfileOptions({
  uid,
  name,
  myUid,
  blocked,
  onClose,
}: {
  uid: string;
  name: string;
  myUid: string;
  blocked: boolean;
  onClose: () => void;
}) {
  const [step, setStep] = useState<'menu' | 'block' | 'report'>('menu');
  const first = name.split(' ')[0] || name;
  const [error, setError] = useState<string | null>(null);

  if (step === 'block') {
    return (
      <Confirm
        title={`Block ${name}?`}
        detail={`${first} won’t be able to follow you, comment on your posts or invite you to a party, and you’ll stop following each other. They won’t be told.`}
        confirmLabel="Block"
        confirmA11y={`Confirm block ${name}`}
        cancelLabel="Cancel"
        run={() => blockUser(myUid, uid)}
        onDone={onClose}
        onCancel={() => setStep('menu')}
      />
    );
  }
  if (step === 'report') {
    return <ReportForm myUid={myUid} target={{ kind: 'user', targetUid: uid }} what={first} onClose={onClose} />;
  }
  const unblock = () => {
    setError(null);
    unblockUser(myUid, uid)
      .then(onClose)
      .catch((cause) => {
        console.warn('Could not unblock', cause);
        setError('That didn’t go through. Please try again.');
      });
  };
  return (
    <View>
      <ErrorText message={error} />
      <Menu
        title={name}
        onClose={onClose}
        options={[
          blocked
            ? { label: `Unblock ${first}`, a11y: `Unblock ${name}`, onPress: unblock }
            : { label: `Block ${first}`, a11y: `Block ${name}`, danger: true, onPress: () => setStep('block') },
          { label: `Report ${first}`, a11y: `Report ${name}`, danger: true, onPress: () => setStep('report') },
        ]}
      />
    </View>
  );
}

/** The "•••" menu on someone's profile: Block (or Unblock) and Report. */
export function ProfileOptionsSheet({
  visible,
  uid,
  name,
  myUid,
  blocked,
  onClose,
}: {
  visible: boolean;
  uid: string;
  name: string;
  myUid: string;
  blocked: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {visible && <ProfileOptions uid={uid} name={name} myUid={myUid} blocked={blocked} onClose={onClose} />}
    </Sheet>
  );
}

// --- Styles -------------------------------------------------------------------------------------

function useStyles() {
  return useThemedStyles(createStyles);
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    backdrop: { flex: 1, justifyContent: 'flex-end' },
    scrim: { flex: 1, backgroundColor: colors.scrim },
    panel: {
      paddingHorizontal: 20,
      paddingTop: 10,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      borderCurve: 'continuous',
      backgroundColor: colors.background,
      boxShadow: colors.floatingShadow,
    },
    grabber: {
      alignSelf: 'center',
      width: 38,
      height: 5,
      marginBottom: 14,
      borderRadius: 3,
      backgroundColor: colors.surfaceBorder,
    },
    menuTitle: {
      marginBottom: 10,
      textAlign: 'center',
      fontFamily: fonts.semiBold,
      fontSize: 14,
      color: colors.icon,
    },
    menu: {
      overflow: 'hidden',
      borderRadius: 22,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
    },
    menuRow: { minHeight: 54, paddingHorizontal: 18, justifyContent: 'center' },
    reasonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    menuDivider: { borderTopWidth: 1, borderTopColor: colors.surfaceBorder },
    rowPressed: { backgroundColor: colors.tile },
    menuText: { fontFamily: fonts.semiBold, fontSize: 16, color: colors.text },
    dangerText: { color: colors.danger },
    radio: {
      width: 22,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.surfaceBorder,
    },
    radioOn: { borderColor: colors.brandAccent },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brandAccent },
    header: { marginBottom: 16, gap: 6 },
    title: {
      fontFamily: fonts.semiBold,
      fontSize: 22,
      letterSpacing: -0.5,
      textAlign: 'center',
      color: colors.text,
    },
    detail: {
      fontFamily: fonts.medium,
      fontSize: 14.5,
      lineHeight: 20,
      textAlign: 'center',
      color: colors.icon,
    },
    thanksMark: {
      alignSelf: 'center',
      width: 52,
      height: 52,
      marginBottom: 14,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 26,
      boxShadow: colors.brandShadow,
    },
    input: {
      minHeight: 110,
      maxHeight: 200,
      paddingHorizontal: 16,
      paddingTop: 14,
      paddingBottom: 14,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      fontFamily: fonts.medium,
      fontSize: 15.5,
      lineHeight: 21,
      color: colors.text,
      textAlignVertical: 'top',
    },
    inputShort: { minHeight: 72, marginTop: 12 },
    counter: {
      marginTop: 6,
      alignSelf: 'flex-end',
      fontFamily: fonts.medium,
      fontSize: 12.5,
      color: colors.iconFaint,
      fontVariant: ['tabular-nums'],
    },
    label: { marginTop: 8, marginBottom: 8, fontFamily: fonts.semiBold, fontSize: 14, color: colors.icon },
    segment: {
      flexDirection: 'row',
      padding: 3,
      borderRadius: 22,
      backgroundColor: colors.tile,
    },
    segmentOption: {
      flex: 1,
      height: 40,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 19,
    },
    segmentOptionOn: { boxShadow: colors.brandShadow },
    segmentText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.text },
    segmentTextOn: { color: colors.onPrimary },
    error: {
      marginTop: 12,
      textAlign: 'center',
      fontFamily: fonts.medium,
      fontSize: 14,
      color: colors.danger,
    },
    primary: {
      height: 54,
      marginTop: 18,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 27,
      borderCurve: 'continuous',
      boxShadow: colors.brandShadow,
    },
    primaryDanger: {
      borderWidth: 2,
      borderColor: colors.dangerRing,
      backgroundColor: colors.danger,
      boxShadow: `0 12px 32px ${colors.dangerShadow}`,
    },
    primaryDisabled: { opacity: 0.45 },
    primaryPressed: { transform: [{ scale: 0.98 }] },
    primaryText: { fontFamily: fonts.semiBold, fontSize: 16.5, color: colors.onPrimary },
    ghost: { height: 48, marginTop: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
    ghostText: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.text },
  });
}
