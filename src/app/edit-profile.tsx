import { BlurTargetView } from 'expo-blur';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, usePreventRemove } from 'expo-router';
import { FirebaseError } from 'firebase/app';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  PixelRatio,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';

import {
  checkHandle,
  DISPLAY_NAME_MAX,
  HANDLE_FORMAT_MESSAGE,
  HANDLE_MAX,
  BLOCKED_HANDLE_MESSAGE,
  handleProblem,
  HANDLE_TAKEN_MESSAGE,
  type HandleStatus,
  parseHandle,
  displayNameProblem,
  normalizeDisplayName,
  PHOTO_MAX_BASE64,
  PHOTO_PREFIX,
  type ProfileUpdate,
  updateProfile,
  useMemberPhoto,
} from '../backend/profile';
import { readableMessage } from '../backend/callableError';
import { checkImage } from '../backend/imageSafety';
import { BrandFill } from '../components/common/BrandFill';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { HapticPressable, successHaptic } from '../components/common/HapticPressable';
import { CheckIcon, ChevronLeftIcon, ImageIcon, TrashIcon } from '../components/common/icons';
import { initials } from '../components/common/MemberAvatar';
import { DEFAULT_AVATARS } from '../../shared/defaultAvatars';
import { useAuth } from '../components/providers/AuthProvider';
import { useTheme, useThemedStyles } from '../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../theme';

/** Stored photos are this many pixels square. */
const PHOTO_SIZE = 256;
const PREVIEW_SIZE = 132;
/** JPEG qualities tried in turn until the photo fits. */
const QUALITIES = [0.72, 0.55, 0.4, 0.28];
/**
 * The snapshot's size as captureRef wants it. On iOS it's in points and rendered at the screen's
 * scale (a 256 "width" comes out 768 pixels on a 3x phone, too big for detailed photos), so it's
 * divided back down; Android takes pixels.
 */
const CAPTURE_SIZE = Platform.OS === 'ios' ? PHOTO_SIZE / PixelRatio.get() : PHOTO_SIZE;

function saveErrorMessage(error: unknown) {
  if (error instanceof FirebaseError) {
    if (
      error.code === 'functions/invalid-argument'
      || error.code === 'functions/failed-precondition'
      || error.code === 'functions/already-exists'
      || error.code === 'functions/aborted'
      || error.code === 'functions/resource-exhausted'
    ) {
      return readableMessage(error.message);
    }
    if (error.code === 'functions/unavailable' || error.code === 'functions/deadline-exceeded') {
      return 'You look offline. Check your connection and try again.';
    }
  }
  return 'Your profile didn’t save. Please try again.';
}

export default function EditProfileRoute() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user, profile, reloadProfile } = useAuth();
  const uid = user?.uid;

  const savedName: string = profile?.displayName || user?.displayName || '';
  const savedPhoto = useMemberPhoto(uid);
  const savedHandle: string | null = typeof profile?.handle === 'string' && profile.handle ? profile.handle : null;

  const [name, setName] = useState(savedName);
  const [handleText, setHandleText] = useState(savedHandle ?? '');
  /** The availability of `checked.handle`, looked up as they type. */
  const [checked, setChecked] = useState<{ handle: string; status: HandleStatus | 'error' } | null>(null);
  /** undefined: unchanged; null: removed; string: a new JPEG data URI. */
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  /** A just-picked image, shown and shrunk to a small JPEG before it becomes `photo`. */
  const [pickedUri, setPickedUri] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [nameTouched, setNameTouched] = useState(false);
  /** Finishes the leave that "Discard changes?" is holding back. */
  const [discardLeave, setDiscardLeave] = useState<(() => void) | null>(null);
  /** Set once they choose Discard, so leaving isn't held back again. */
  const [discarding, setDiscarding] = useState(false);
  const blurTarget = useRef<ComponentRef<typeof View>>(null);
  const captureTarget = useRef<ComponentRef<typeof View>>(null);

  const trimmed = normalizeDisplayName(name);
  const nameProblem = displayNameProblem(trimmed);
  const shownPhoto = pickedUri ?? (photo === undefined ? savedPhoto : photo);
  const nameChanged = trimmed !== savedName;
  const handleEmpty = handleText.trim().replace(/^@/, '') === '';
  const handle = handleEmpty ? null : parseHandle(handleText);
  const handleInvalid = !handleEmpty && handle === null;
  const handleChanged = !handleInvalid && handle !== savedHandle;
  const handleStatus = handle && checked?.handle === handle ? checked.status : undefined;
  const handleTaken = handleChanged && handleStatus === 'taken';
  const handleBlocked = handleChanged && handle !== null && handleProblem(handle) !== null;
  const photoChanged = photo !== undefined && photo !== (savedPhoto ?? null);
  const dirty = nameChanged || photoChanged || pickedUri !== null
    || handleChanged || (handleInvalid && handleText !== (savedHandle ?? ''));
  const canSave = dirty && !nameProblem && !handleInvalid && !handleTaken && !handleBlocked && !saving && !processing;

  // Look the username up shortly after they stop typing.
  useEffect(() => {
    if (!uid || !handle || handle === savedHandle) return;
    let active = true;
    const timer = setTimeout(() => {
      checkHandle(handle, uid)
        .then((status) => active && setChecked({ handle, status }))
        .catch(() => active && setChecked({ handle, status: 'error' }));
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [handle, savedHandle, uid]);

  // Leaving with edits (back button, swipe or Android back) asks first.
  // `repeat` is the only way to finish the held-back leave: dispatching its action again would
  // just be held back again.
  usePreventRemove(dirty && !saved && !discarding, ({ repeat }) => setDiscardLeave(() => repeat));

  useEffect(() => {
    if (saved) router.back();
  }, [saved]);

  async function choosePhoto() {
    if (processing || saving) return;
    setPhotoError(null);
    // The system photo picker runs outside the app, so it needs no photo library permission
    // (PHPicker on iOS 14+, the Android photo picker). The camera is never offered.
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
      // On the web there's no view snapshot, so use the picker's own (cropped) JPEG.
      base64: Platform.OS === 'web',
    }).catch((cause: unknown) => {
      console.warn('Could not open the photo picker', cause);
      setPhotoError('Your photos couldn’t be opened. Please try again.');
      return null;
    });
    if (!result || result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    if (Platform.OS === 'web') {
      const data = asset.base64 ?? '';
      if (!data || data.length > PHOTO_MAX_BASE64) {
        setPhotoError('That photo is too large. Try a smaller one.');
        return;
      }
      setProcessing(true);
      const check = await checkImage(data);
      setProcessing(false);
      if (check.ok) setPhoto(`${PHOTO_PREFIX}${data}`);
      else setPhotoError(check.message);
      return;
    }
    setProcessing(true);
    setPickedUri(asset.uri);
  }

  /** Once the picked image is on screen, snapshot it as a small square JPEG. */
  async function shrinkPicked() {
    if (!pickedUri || !captureTarget.current) return;
    try {
      let data = '';
      for (const quality of QUALITIES) {
        data = await captureRef(captureTarget, {
          format: 'jpg',
          quality,
          width: CAPTURE_SIZE,
          height: CAPTURE_SIZE,
          result: 'base64',
        });
        if (data.length <= PHOTO_MAX_BASE64) break;
      }
      if (!data || data.length > PHOTO_MAX_BASE64) {
        setPhotoError('That photo is too detailed to use. Try a different one.');
      } else {
        // SafeSearch looks at it before it's shown; updateProfile checks again on save.
        const check = await checkImage(data);
        if (check.ok) setPhoto(`${PHOTO_PREFIX}${data}`);
        else setPhotoError(check.message);
      }
    } catch (cause) {
      console.warn('Could not prepare the photo', cause);
      setPhotoError('That photo couldn’t be used. Try a different one.');
    } finally {
      setPickedUri(null);
      setProcessing(false);
    }
  }

  async function save() {
    setNameTouched(true);
    if (!canSave) return;
    const update: ProfileUpdate = {};
    if (nameChanged) update.displayName = trimmed;
    if (photoChanged) update.photo = photo ?? null;
    if (handleChanged) update.handle = handle;
    setSaving(true);
    setError(null);
    try {
      await updateProfile(update);
      await reloadProfile();
      successHaptic();
      setSaved(true);
    } catch (cause) {
      console.warn('Could not save the profile', cause);
      if (cause instanceof FirebaseError && cause.code === 'functions/already-exists' && handle) {
        setChecked({ handle, status: 'taken' });
      }
      setError(saveErrorMessage(cause));
      setSaving(false);
    }
  }

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

  return (
    <View style={styles.root}>
      <BlurTargetView ref={blurTarget} style={styles.root}>
        <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView
            style={styles.screen}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 }}
          >
            <View style={styles.header}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Back"
                onPress={goBack}
                style={({ pressed }) => [styles.roundButton, pressed && styles.roundButtonPressed]}
              >
                <ChevronLeftIcon color={colors.text} />
              </HapticPressable>
              <Text accessibilityRole="header" style={styles.title}>
                Edit profile
              </Text>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Save profile"
                accessibilityState={{ disabled: !canSave, busy: saving }}
                disabled={!canSave}
                onPress={() => void save()}
                style={({ pressed }) => [
                  styles.saveButton,
                  !canSave && styles.saveButtonDisabled,
                  pressed && styles.saveButtonPressed,
                ]}
              >
                {canSave && <BrandFill style={StyleSheet.absoluteFill} />}
                {saving ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={[styles.saveText, !canSave && styles.saveTextDisabled]} maxFontSizeMultiplier={1.1}>
                    Save
                  </Text>
                )}
              </HapticPressable>
            </View>

            <View style={styles.photoBlock}>
              <HapticPressable
                accessibilityRole="button"
                accessibilityLabel="Change profile photo"
                disabled={processing || saving}
                onPress={() => void choosePhoto()}
                style={({ pressed }) => [styles.photoRing, pressed && styles.photoRingPressed]}
              >
                <BrandFill style={StyleSheet.absoluteFill} />
                <View style={styles.photoClip}>
                  {shownPhoto ? (
                    // The square snapshotted into the stored JPEG; the ring around it clips it round.
                    <View ref={captureTarget} collapsable={false} style={styles.photoSquare}>
                      <Image
                        source={{ uri: shownPhoto }}
                        style={StyleSheet.absoluteFill}
                        contentFit="cover"
                        accessible={false}
                        onLoad={pickedUri ? () => void shrinkPicked() : undefined}
                        onError={pickedUri ? () => {
                          setPickedUri(null);
                          setProcessing(false);
                          setPhotoError('That photo couldn’t be opened. Try a different one.');
                        } : undefined}
                      />
                    </View>
                  ) : (
                    <Text style={styles.photoInitials} maxFontSizeMultiplier={1}>
                      {initials(trimmed || savedName || '?')}
                    </Text>
                  )}
                  {processing && (
                    <View style={styles.photoBusy}>
                      <ActivityIndicator color="#FFFFFF" />
                    </View>
                  )}
                </View>
              </HapticPressable>

              <View style={styles.photoActions}>
                <HapticPressable
                  accessibilityRole="button"
                  accessibilityLabel="Choose photo"
                  disabled={processing || saving}
                  onPress={() => void choosePhoto()}
                  style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
                >
                  <ImageIcon color={colors.brandAccent} size={18} />
                  <Text style={styles.pillText} maxFontSizeMultiplier={1.2}>
                    {shownPhoto ? 'Change photo' : 'Choose photo'}
                  </Text>
                </HapticPressable>
                {!!shownPhoto && !processing && (
                  <HapticPressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove photo"
                    disabled={saving}
                    onPress={() => {
                      setPhotoError(null);
                      setPhoto(null);
                    }}
                    style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
                  >
                    <TrashIcon color={colors.danger} size={16} />
                    <Text style={[styles.pillText, styles.pillTextDanger]} maxFontSizeMultiplier={1.2}>
                      Remove
                    </Text>
                  </HapticPressable>
                )}
              </View>
              <View style={styles.avatars}>
                <Text style={styles.avatarsLabel} maxFontSizeMultiplier={1.2}>
                  Or pick an avatar
                </Text>
                <View style={styles.avatarRow}>
                  {DEFAULT_AVATARS.map((avatar) => {
                    const selected = !pickedUri && shownPhoto === avatar.photo;
                    return (
                      <HapticPressable
                        key={avatar.id}
                        accessibilityRole="button"
                        accessibilityLabel={`${avatar.label} avatar`}
                        accessibilityState={{ selected }}
                        disabled={processing || saving}
                        onPress={() => {
                          setPhotoError(null);
                          setPickedUri(null);
                          setPhoto(avatar.photo);
                        }}
                        style={({ pressed }) => [
                          styles.avatarChoice,
                          selected && styles.avatarChoiceSelected,
                          pressed && styles.photoRingPressed,
                        ]}
                      >
                        <Image source={{ uri: avatar.photo }} style={styles.avatarImage} />
                      </HapticPressable>
                    );
                  })}
                </View>
              </View>
              {!!photoError && (
                <Text accessibilityRole="alert" style={styles.error}>
                  {photoError}
                </Text>
              )}
            </View>

            <Text style={styles.sectionTitle}>Name</Text>
            <Text style={styles.sectionDetail}>How you appear on Discover, posts and parties.</Text>
            <View style={[styles.field, nameTouched && nameProblem && styles.fieldInvalid]}>
              <TextInput
                accessibilityLabel="Display name"
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  setError(null);
                }}
                onBlur={() => setNameTouched(true)}
                placeholder="Your name"
                placeholderTextColor={colors.iconFaint}
                autoCapitalize="words"
                autoComplete="name"
                autoCorrect={false}
                maxLength={DISPLAY_NAME_MAX + 10}
                returnKeyType="done"
                onSubmitEditing={() => void save()}
                editable={!saving}
                style={styles.input}
                maxFontSizeMultiplier={1.3}
              />
              <Text
                style={[styles.counter, trimmed.length > DISPLAY_NAME_MAX && styles.counterOver]}
                maxFontSizeMultiplier={1.1}
              >
                {trimmed.length}/{DISPLAY_NAME_MAX}
              </Text>
            </View>
            {nameTouched && !!nameProblem && (
              <Text accessibilityRole="alert" style={[styles.error, styles.fieldError]}>
                {nameProblem}
              </Text>
            )}

            <Text style={[styles.sectionTitle, styles.sectionSpaced]}>Username</Text>
            <Text style={styles.sectionDetail}>Unique to you. Friends can find you by it.</Text>
            <View style={[styles.field, (handleInvalid || handleTaken || handleBlocked) && styles.fieldInvalid]}>
              <Text style={styles.at} maxFontSizeMultiplier={1.3}>@</Text>
              <TextInput
                accessibilityLabel="Username"
                value={handleText}
                onChangeText={(text) => {
                  setHandleText(text.replace(/^@/, '').replace(/\s/g, '').toLowerCase());
                  setError(null);
                }}
                placeholder="username"
                placeholderTextColor={colors.iconFaint}
                autoCapitalize="none"
                autoComplete="username"
                autoCorrect={false}
                spellCheck={false}
                maxLength={HANDLE_MAX + 5}
                returnKeyType="done"
                onSubmitEditing={() => void save()}
                editable={!saving}
                style={styles.input}
                maxFontSizeMultiplier={1.3}
              />
              {handleChanged && !!handle && !handleBlocked && handleStatus === undefined && (
                <ActivityIndicator color={colors.iconFaint} />
              )}
              {handleChanged && !!handle && !handleBlocked && (handleStatus === 'available' || handleStatus === 'yours') && (
                <View style={styles.available}>
                  <CheckIcon color={colors.onPrimary} size={11} />
                </View>
              )}
            </View>
            <HandleHint
              styles={styles}
              invalid={handleInvalid}
              blocked={handleBlocked}
              changed={handleChanged}
              handle={handle}
              status={handleStatus}
              removing={handleChanged && handle === null}
            />

            {!!error && (
              <Text accessibilityRole="alert" style={[styles.error, styles.saveError]}>
                {error}
              </Text>
            )}
          </ScrollView>
        </KeyboardAvoidingView>
      </BlurTargetView>
      <ConfirmDialog
        visible={discardLeave !== null}
        title="Discard changes?"
        detail="Your profile edits haven’t been saved."
        confirmLabel="Discard"
        blurTarget={blurTarget}
        onCancel={() => setDiscardLeave(null)}
        onConfirm={() => {
          const leave = discardLeave;
          setDiscarding(true);
          setDiscardLeave(null);
          leave?.();
        }}
      />
    </View>
  );
}

/** Under the username: format problems, availability, or what removing it means. */
function HandleHint({ styles, invalid, blocked, changed, handle, status, removing }: {
  styles: ReturnType<typeof createStyles>;
  invalid: boolean;
  blocked: boolean;
  changed: boolean;
  handle: string | null;
  status: HandleStatus | 'error' | undefined;
  removing: boolean;
}) {
  let text: string | null = null;
  let bad = false;
  if (invalid) {
    text = HANDLE_FORMAT_MESSAGE;
    bad = true;
  } else if (blocked) {
    text = BLOCKED_HANDLE_MESSAGE;
    bad = true;
  } else if (removing) {
    text = 'Saving with no username removes yours.';
  } else if (changed && handle && status === 'taken') {
    text = HANDLE_TAKEN_MESSAGE;
    bad = true;
  } else if (changed && handle && (status === 'available' || status === 'yours')) {
    text = `@${handle} is available.`;
  }
  if (!text) return null;
  return (
    <Text
      accessibilityRole={bad ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      style={[styles.hint, bad && styles.hintBad]}
    >
      {text}
    </Text>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    screen: { flex: 1, paddingHorizontal: 20, backgroundColor: colors.background },
    header: {
      height: 48,
      marginBottom: 18,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    roundButton: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    roundButtonPressed: { backgroundColor: colors.tilePressed },
    title: { fontFamily: fonts.semiBold, fontSize: 21, letterSpacing: -0.4, color: colors.text },
    saveButton: {
      minWidth: 72,
      height: 42,
      paddingHorizontal: 16,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 21,
      boxShadow: colors.brandShadow,
    },
    saveButtonDisabled: { boxShadow: 'none', backgroundColor: colors.tile },
    saveButtonPressed: { transform: [{ scale: 0.96 }] },
    saveText: { fontFamily: fonts.semiBold, fontSize: 15.5, color: colors.onPrimary },
    saveTextDisabled: { color: colors.iconFaint },

    photoBlock: { alignItems: 'center', marginBottom: 30 },
    photoRing: {
      width: PREVIEW_SIZE + 8,
      height: PREVIEW_SIZE + 8,
      padding: 4,
      overflow: 'hidden',
      borderRadius: (PREVIEW_SIZE + 8) / 2,
      boxShadow: colors.brandShadow,
    },
    photoRingPressed: { transform: [{ scale: 0.97 }] },
    photoClip: {
      flex: 1,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: PREVIEW_SIZE / 2,
      borderWidth: 3,
      borderColor: colors.background,
      backgroundColor: '#E4ECFF',
    },
    photoSquare: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
    photoInitials: { paddingHorizontal: 4, fontFamily: fonts.display, fontSize: 46, color: '#0045F5' },
    photoBusy: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(0, 18, 64, 0.35)',
    },
    photoActions: { marginTop: 16, flexDirection: 'row', gap: 10 },
    avatars: { marginTop: 20, alignItems: 'center', gap: 10 },
    avatarsLabel: { fontFamily: fonts.medium, fontSize: 13, color: colors.icon },
    avatarRow: { flexDirection: 'row', gap: 14 },
    avatarChoice: {
      width: 58,
      height: 58,
      padding: 3,
      borderRadius: 29,
      borderWidth: 2,
      borderColor: 'transparent',
    },
    avatarChoiceSelected: { borderColor: colors.brandAccent },
    avatarImage: { width: '100%', height: '100%', borderRadius: 26 },
    pill: {
      height: 40,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      paddingHorizontal: 15,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    pillPressed: { backgroundColor: colors.tilePressed },
    pillText: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.brandAccent },
    pillTextDanger: { color: colors.danger },

    sectionSpaced: { marginTop: 30 },
    sectionTitle: { fontFamily: fonts.semiBold, fontSize: 22, letterSpacing: -0.6, color: colors.text },
    sectionDetail: { marginTop: 4, marginBottom: 14, fontFamily: fonts.medium, fontSize: 14, color: colors.icon },
    field: {
      minHeight: 58,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      borderRadius: 20,
      borderCurve: 'continuous',
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      boxShadow: colors.floatingShadow,
    },
    fieldInvalid: { borderColor: colors.danger },
    input: { flex: 1, paddingVertical: 14, fontFamily: fonts.semiBold, fontSize: 17, color: colors.text },
    counter: { marginLeft: 10, fontFamily: fonts.medium, fontSize: 12.5, color: colors.iconFaint, fontVariant: ['tabular-nums'] },
    counterOver: { color: colors.danger },
    at: { marginRight: 2, fontFamily: fonts.semiBold, fontSize: 17, color: colors.iconFaint },
    available: {
      width: 20,
      height: 20,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 10,
      backgroundColor: colors.success,
    },
    hint: { marginTop: 8, paddingHorizontal: 4, fontFamily: fonts.medium, fontSize: 13.5, color: colors.icon },
    hintBad: { color: colors.danger },

    radio: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 12,
      borderWidth: 1.5,
      borderColor: colors.iconFaint,
    },
    radioSelected: { borderWidth: 0, backgroundColor: colors.primary },

    error: { marginTop: 10, fontFamily: fonts.medium, fontSize: 14, color: colors.danger, textAlign: 'center' },
    saveError: { marginTop: 24 },
    fieldError: { textAlign: 'left', paddingHorizontal: 4 },
  });
}
