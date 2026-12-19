import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { getFirebaseServices } from '../backend/firebase';
import { useAuth } from '../components/providers/AuthProvider';
import { useTheme } from '../components/providers/ThemeProvider';
import {
  validateOnboardingAnswers,
  type GenderChoice,
  type HealthIntegrationInput,
  type HealthScope,
  type HeightUnit,
  type OnboardingAnswers,
  type WeightUnit,
} from '../../shared/contracts';
import { fonts, type ThemeColors } from '../theme';

type Draft = {
  displayName: string;
  gender: GenderChoice | '';
  genderSelfDescription: string;
  ageYears: string;
  height: string;
  heightUnit: HeightUnit;
  bodyWeight: string;
  weightUnit: WeightUnit;
  goal: OnboardingAnswers['goal'] | '';
  experienceLevel: OnboardingAnswers['experienceLevel'] | '';
  workoutStyle: OnboardingAnswers['workoutStyle'] | '';
  sessionsPerWeek: string;
  includeCardio: boolean | null;
  muscleGroupEmphasis: string[];
  targetSessionMinutes: string;
  trainingLocation: OnboardingAnswers['trainingLocation'] | '';
  equipmentIds: string;
};

const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core'];
const ANDROID_PERMISSIONS: Record<HealthScope, string> = {
  workoutSessions: 'android.permission.health.READ_EXERCISE',
  bodyWeight: 'android.permission.health.READ_WEIGHT',
  height: 'android.permission.health.READ_HEIGHT',
  activeEnergy: 'android.permission.health.READ_ACTIVE_CALORIES_BURNED',
  heartRate: 'android.permission.health.READ_HEART_RATE',
};

function defaultHeightUnit(): HeightUnit {
  const locale = Intl.NumberFormat().resolvedOptions().locale;
  return /(?:^|[-_])(US|LR)(?:$|[-_])/i.test(locale) ? 'in' : 'cm';
}

function emptyDraft(displayName = ''): Draft {
  return {
    displayName,
    gender: '',
    genderSelfDescription: '',
    ageYears: '',
    height: '',
    heightUnit: defaultHeightUnit(),
    bodyWeight: '',
    weightUnit: 'kg',
    goal: '',
    experienceLevel: '',
    workoutStyle: '',
    sessionsPerWeek: '',
    includeCardio: null,
    muscleGroupEmphasis: [],
    targetSessionMinutes: '',
    trainingLocation: '',
    equipmentIds: '',
  };
}

export default function OnboardingRoute() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(user?.displayName ?? ''));
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [healthIntegration, setHealthIntegration] = useState<HealthIntegrationInput>(() => ({
    platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
    permissionStatus: 'notRequested',
    consentStatus: 'notRequested',
    grantedScopes: [],
  }));
  const storageKey = `upward:onboarding:${user?.uid ?? 'unknown'}`;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey)
      .then((stored) => {
        if (!active) return;
        if (stored) {
          const parsed: unknown = JSON.parse(stored);
          if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
            setDraft({ ...emptyDraft(user?.displayName ?? ''), ...(parsed as Partial<Draft>) });
          }
        }
        setLoaded(true);
      })
      .catch((error) => {
        console.error('Could not restore onboarding progress', error);
        if (active) {
          setDraftError('Your saved onboarding progress could not be loaded. You can continue and try again later.');
          setLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [storageKey, user?.displayName]);

  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      AsyncStorage.setItem(storageKey, JSON.stringify(draft)).catch((error) => {
        console.error('Could not save onboarding progress', error);
        setDraftError('Onboarding progress could not be saved on this device. Keep the app open until setup finishes.');
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [draft, loaded, storageKey]);

  function update<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function connectHealthData() {
    setErrorMessage(null);
    if (Platform.OS === 'web') {
      setHealthIntegration((current) => ({ ...current, permissionStatus: 'unavailable' }));
      return;
    }

    setBusy(true);
    try {
      const HealthKit = await import('@appeeky/expo-healthkit');
      if (!HealthKit.isAvailable()) {
        setHealthIntegration((current) => ({ ...current, permissionStatus: 'unavailable' }));
        return;
      }

      const healthScopeTypes: { scope: HealthScope; type: string }[] = [
        { scope: 'workoutSessions', type: HealthKit.WorkoutType.workout },
        { scope: 'bodyWeight', type: HealthKit.QuantityType.bodyMass },
        { scope: 'height', type: HealthKit.QuantityType.height },
        { scope: 'activeEnergy', type: HealthKit.QuantityType.activeEnergyBurned },
        { scope: 'heartRate', type: HealthKit.QuantityType.heartRate },
      ];
      const supportedTypes = new Set(HealthKit.getSupportedTypes());
      const availableScopes = healthScopeTypes.filter(({ type }) => supportedTypes.has(type));
      if (availableScopes.length === 0) {
        setHealthIntegration((current) => ({ ...current, permissionStatus: 'unavailable' }));
        return;
      }

      await HealthKit.requestAuthorization({
        toRead: availableScopes.map(({ type }) => type),
        toShare: [],
      });
      if (Platform.OS === 'android') {
        const permissions = new Set(await HealthKit.getGrantedPermissions());
        const grantedScopes = availableScopes
          .filter(({ scope }) => permissions.has(ANDROID_PERMISSIONS[scope]))
          .map(({ scope }) => scope);
        setHealthIntegration((current) => ({
          ...current,
          permissionStatus:
            grantedScopes.length === 0
              ? 'denied'
              : grantedScopes.length === availableScopes.length
                ? 'granted'
                : 'partial',
          consentStatus: 'requested',
          grantedScopes,
        }));
      } else {
        setHealthIntegration((current) => ({
          ...current,
          permissionStatus: 'unknown',
          consentStatus: 'requested',
          grantedScopes: [],
        }));
      }
    } catch (error) {
      if (error instanceof Error && error.message.includes("Cannot find native module 'ExpoHealthKit'")) {
        setHealthIntegration((current) => ({ ...current, permissionStatus: 'unavailable' }));
        return;
      }
      console.error('Could not request health permissions', error);
      setHealthIntegration((current) => ({
        ...current,
        permissionStatus: 'unknown',
        consentStatus: 'requested',
        grantedScopes: [],
      }));
      setErrorMessage('Health access was not connected. You can still enter your measurements manually.');
    } finally {
      setBusy(false);
    }
  }

  async function submitOnboarding() {
    if (!user || busy) return;
    setBusy(true);
    setErrorMessage(null);
    try {
      const heightNumber = Number(draft.height);
      const answers = validateOnboardingAnswers({
        displayName: draft.displayName,
        gender: draft.gender,
        ...(draft.genderSelfDescription.trim()
          ? { genderSelfDescription: draft.genderSelfDescription }
          : {}),
        ageYears: Number(draft.ageYears),
        heightCm: draft.heightUnit === 'in' ? heightNumber * 2.54 : heightNumber,
        heightDisplayUnit: draft.heightUnit,
        bodyWeightValue: Number(draft.bodyWeight),
        bodyWeightUnit: draft.weightUnit,
        goal: draft.goal,
        experienceLevel: draft.experienceLevel,
        workoutStyle: draft.workoutStyle,
        sessionsPerWeek: Number(draft.sessionsPerWeek),
        includeCardio: draft.includeCardio,
        muscleGroupEmphasis: draft.muscleGroupEmphasis,
        targetSessionMinutes: Number(draft.targetSessionMinutes),
        trainingLocation: draft.trainingLocation,
        ...(draft.equipmentIds.trim()
          ? {
              equipmentIds: draft.equipmentIds
                .split(',')
                .map((id) => id.trim())
                .filter(Boolean),
            }
          : {}),
      });
      const { functions } = getFirebaseServices();
      const complete = httpsCallable(functions, 'completeOnboarding');
      await complete({
        answers,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        healthIntegration,
      });
      await AsyncStorage.removeItem(storageKey);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Onboarding could not be saved. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const choices = {
    gender: [
      { value: 'woman', label: 'Woman' },
      { value: 'man', label: 'Man' },
      { value: 'nonBinary', label: 'Non-binary' },
      { value: 'selfDescribed', label: 'Self-describe' },
      { value: 'preferNotToSay', label: 'Prefer not to say' },
    ],
    goal: [
      { value: 'buildMuscle', label: 'Build muscle' },
      { value: 'loseFat', label: 'Lose fat' },
      { value: 'buildStrength', label: 'Build strength' },
    ],
    experienceLevel: [
      { value: 'beginner', label: 'Beginner' },
      { value: 'intermediate', label: 'Intermediate' },
      { value: 'advanced', label: 'Advanced' },
    ],
    workoutStyle: [
      { value: 'guided', label: 'Guided' },
      { value: 'buildYourOwn', label: 'Build my own' },
    ],
    trainingLocation: [
      { value: 'commercialGym', label: 'Commercial gym' },
      { value: 'smallGym', label: 'Small gym' },
      { value: 'homeGym', label: 'Home gym' },
      { value: 'bodyweightOnly', label: 'Bodyweight only' },
    ],
  };

  if (!loaded) {
    return (
      <View style={[styles.loading, { paddingTop: insets.top }]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.help}>Restoring your saved setup…</Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.screen, { paddingTop: insets.top + 16 }]}
    >
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.eyebrow}>UPWARD · SETUP</Text>
        <Text accessibilityRole="header" style={styles.title}>A plan that fits you</Text>
        <Text style={styles.subtitle}>Your answers stay private and help tailor your training.</Text>

        <Section title="About you" styles={styles}>
          <Field label="Display name" value={draft.displayName} onChangeText={(value) => update('displayName', value)} styles={styles} />
          <Text style={styles.label}>Gender</Text>
          <ChoiceGroup
            options={choices.gender}
            selected={draft.gender}
            onSelect={(value) => update('gender', value as GenderChoice)}
            styles={styles}
          />
          {draft.gender === 'selfDescribed' && (
            <Field label="How do you describe yourself?" value={draft.genderSelfDescription} onChangeText={(value) => update('genderSelfDescription', value)} styles={styles} />
          )}
          <Field label="Age in years" value={draft.ageYears} onChangeText={(value) => update('ageYears', value)} keyboardType="number-pad" styles={styles} />
          <Text style={styles.label}>Height</Text>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Height"
              keyboardType="decimal-pad"
              onChangeText={(value) => update('height', value)}
              placeholder={draft.heightUnit === 'cm' ? 'e.g. 170' : 'e.g. 67'}
              placeholderTextColor={colors.icon}
              style={[styles.input, styles.flex]}
              value={draft.height}
            />
            <ChoiceGroup
              compact
              options={[{ value: 'cm', label: 'cm' }, { value: 'in', label: 'in' }]}
              selected={draft.heightUnit}
              onSelect={(value) => update('heightUnit', value as HeightUnit)}
              styles={styles}
            />
          </View>
          <Text style={styles.label}>Body weight</Text>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Body weight"
              keyboardType="decimal-pad"
              onChangeText={(value) => update('bodyWeight', value)}
              placeholder="Your current weight"
              placeholderTextColor={colors.icon}
              style={[styles.input, styles.flex]}
              value={draft.bodyWeight}
            />
            <ChoiceGroup
              compact
              options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
              selected={draft.weightUnit}
              onSelect={(value) => update('weightUnit', value as WeightUnit)}
              styles={styles}
            />
          </View>
        </Section>

        <Section title="Training preferences" styles={styles}>
          <Text style={styles.label}>Your goal</Text>
          <ChoiceGroup options={choices.goal} selected={draft.goal} onSelect={(value) => update('goal', value as Draft['goal'])} styles={styles} />
          <Text style={styles.label}>Experience</Text>
          <ChoiceGroup options={choices.experienceLevel} selected={draft.experienceLevel} onSelect={(value) => update('experienceLevel', value as Draft['experienceLevel'])} styles={styles} />
          <Text style={styles.label}>Workout style</Text>
          <ChoiceGroup options={choices.workoutStyle} selected={draft.workoutStyle} onSelect={(value) => update('workoutStyle', value as Draft['workoutStyle'])} styles={styles} />
          <Text style={styles.label}>Sessions per week</Text>
          <ChoiceGroup options={[1, 2, 3, 4, 5, 6, 7].map((value) => ({ value: String(value), label: String(value) }))} selected={draft.sessionsPerWeek} onSelect={(value) => update('sessionsPerWeek', value)} styles={styles} />
          <Text style={styles.label}>Include cardio?</Text>
          <ChoiceGroup options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} selected={draft.includeCardio === null ? '' : draft.includeCardio ? 'yes' : 'no'} onSelect={(value) => update('includeCardio', value === 'yes')} styles={styles} />
          <Text style={styles.label}>Muscle groups to emphasize</Text>
          <ChoiceGroup
            options={MUSCLE_GROUPS.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }))}
            selected={draft.muscleGroupEmphasis}
            onSelect={(value) => update(
              'muscleGroupEmphasis',
              draft.muscleGroupEmphasis.includes(value)
                ? draft.muscleGroupEmphasis.filter((item) => item !== value)
                : [...draft.muscleGroupEmphasis, value],
            )}
            multiple
            styles={styles}
          />
          <Text style={styles.label}>Target session length</Text>
          <ChoiceGroup options={[30, 45, 60, 75, 90, 120].map((value) => ({ value: String(value), label: `${value} min` }))} selected={draft.targetSessionMinutes} onSelect={(value) => update('targetSessionMinutes', value)} styles={styles} />
          <Text style={styles.label}>Where do you train?</Text>
          <ChoiceGroup options={choices.trainingLocation} selected={draft.trainingLocation} onSelect={(value) => update('trainingLocation', value as Draft['trainingLocation'])} styles={styles} />
          <Field
            label="Equipment IDs (optional, comma separated)"
            value={draft.equipmentIds}
            onChangeText={(value) => update('equipmentIds', value)}
            styles={styles}
          />
        </Section>

        <Section title="Health data (optional)" styles={styles}>
          <Text style={styles.help}>
            We only request read access to workouts, weight, height, active calories, and heart rate.
            You can continue with manual entry if you decline.
          </Text>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() => void connectHealthData()}
            style={[styles.secondaryButton, busy && styles.disabled]}
          >
            <Text style={styles.secondaryText}>
              {healthIntegration.permissionStatus === 'unavailable'
                ? 'Health data unavailable'
                : healthIntegration.consentStatus === 'requested'
                ? healthIntegration.permissionStatus === 'unknown'
                  ? 'Health access requested'
                  : `Health access: ${healthIntegration.permissionStatus}`
                : 'Connect health data'}
            </Text>
          </Pressable>
          {healthIntegration.permissionStatus === 'unavailable' && (
            <Text style={styles.help}>
              {Platform.OS === 'web'
                ? 'Health data connections are available in the iOS or Android app.'
                : 'This app build does not include HealthKit or Health Connect. Use a development build to connect; you can still enter measurements manually.'}
            </Text>
          )}
          <Text style={styles.help}>Your health information is private and is never shared socially.</Text>
        </Section>

        {draftError && <Text accessibilityRole="alert" style={styles.error}>{draftError}</Text>}
        {errorMessage && <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>}
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void submitOnboarding()}
          style={[styles.primaryButton, busy && styles.disabled]}
        >
          {busy ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.primaryText}>Save and continue</Text>}
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Section({ title, children, styles }: { title: string; children: React.ReactNode; styles: ReturnType<typeof createStyles> }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Field({
  label,
  value,
  onChangeText,
  keyboardType = 'default',
  styles,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  keyboardType?: 'default' | 'number-pad' | 'decimal-pad';
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={label}
        style={styles.input}
        value={value}
      />
    </>
  );
}

function ChoiceGroup({
  options,
  selected,
  onSelect,
  multiple = false,
  compact = false,
  styles,
}: {
  options: { value: string; label: string }[];
  selected: string | string[];
  onSelect: (value: string) => void;
  multiple?: boolean;
  compact?: boolean;
  styles: ReturnType<typeof createStyles>;
}) {
  return (
    <View style={[styles.choiceGroup, compact && styles.compactChoiceGroup]}>
      {options.map((option) => {
        const active = Array.isArray(selected)
          ? selected.includes(option.value)
          : selected === option.value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected: active, ...(multiple ? { checked: active } : {}) }}
            onPress={() => onSelect(option.value)}
            style={[styles.choice, active && styles.choiceSelected, compact && styles.compactChoice]}
          >
            <Text style={[styles.choiceText, active && styles.choiceTextSelected]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background, gap: 12 },
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: 20, gap: 16 },
    eyebrow: { color: colors.primary, fontFamily: fonts.semiBold, fontSize: 12, letterSpacing: 1.8 },
    title: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 28, letterSpacing: -0.8 },
    subtitle: { marginTop: -8, color: colors.icon, fontFamily: fonts.medium, fontSize: 14, lineHeight: 21 },
    section: { padding: 16, gap: 10, borderRadius: 22, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.surface },
    sectionTitle: { marginBottom: 2, color: colors.text, fontFamily: fonts.semiBold, fontSize: 18 },
    label: { marginTop: 6, color: colors.text, fontFamily: fonts.semiBold, fontSize: 13 },
    input: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: colors.surfaceBorder, paddingHorizontal: 14, color: colors.text, fontFamily: fonts.medium, backgroundColor: colors.background },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    flex: { flex: 1 },
    choiceGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    compactChoiceGroup: { flexWrap: 'nowrap' },
    choice: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: colors.surfaceBorder, backgroundColor: colors.background },
    compactChoice: { minHeight: 44, paddingHorizontal: 13 },
    choiceSelected: { borderColor: colors.primary, backgroundColor: colors.brandTint },
    choiceText: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12 },
    choiceTextSelected: { color: colors.primary, fontFamily: fonts.semiBold },
    help: { color: colors.icon, fontFamily: fonts.medium, fontSize: 12, lineHeight: 18 },
    secondaryButton: { minHeight: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 15, borderWidth: 1, borderColor: colors.surfaceBorder },
    secondaryText: { color: colors.text, fontFamily: fonts.semiBold, fontSize: 13 },
    primaryButton: { minHeight: 54, justifyContent: 'center', alignItems: 'center', borderRadius: 18, backgroundColor: colors.primary },
    primaryText: { color: colors.onPrimary, fontFamily: fonts.semiBold, fontSize: 15 },
    disabled: { opacity: 0.6 },
    error: { color: colors.danger, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19 },
  });
}
