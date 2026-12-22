import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  addComment,
  type Comment,
  deleteComment,
  type Post,
  type ReportTarget,
  subscribeComments,
  subscribePost,
} from '../../backend/social';
import { useBlocks, useKudos } from '../../backend/useSocial';
import {
  MilestoneCard,
  postLinks,
  toCard,
  WorkoutCard,
} from '../../components/screens/DiscoverScreen';
import { PostOptionsSheet, ReportSheet } from '../../components/social/SocialSheets';
import { ChevronLeftIcon } from '../../components/common/icons';
import { BrandFill } from '../../components/common/BrandFill';
import { HapticPressable } from '../../components/common/HapticPressable';
import { MemberAvatar } from '../../components/common/MemberAvatar';
import { useAuth } from '../../components/providers/AuthProvider';
import { useTheme, useThemedStyles } from '../../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_COMMENT = 500;

function timeAgo(date: Date, now: number) {
  const minutes = Math.max(0, Math.round((now - date.getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** The post itself, drawn as it is on Discover: stats, exercises or card, and kudos. */
function PostDetails({
  post,
  myUid,
  openedAt,
  ...actions
}: {
  post: Post;
  myUid: string;
  openedAt: number;
  given: boolean;
  onKudos: () => void;
  onComments: () => void;
  onMore: () => void;
  mine: boolean;
}) {
  const card = toCard({
    ...post,
    minutesAgo: Math.max(0, Math.round((openedAt - post.createdAt.getTime()) / 60000)),
  });
  // Already on the post: the card doesn't open it again, and Comments goes to the box below.
  const { onProfile } = postLinks(post, myUid);
  return card.kind === 'workout' ? (
    <WorkoutCard post={card} {...actions} onProfile={onProfile} />
  ) : (
    <MilestoneCard post={card} {...actions} onProfile={onProfile} />
  );
}

/** A post, its comments, and a box to add one. */
export default function PostRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useThemedStyles(createStyles);
  const { user, profile } = useAuth();
  const uid = user?.uid ?? '';
  const myName = profile?.displayName || user?.displayName || 'Upward member';

  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const [comments, setComments] = useState<{ list: Comment[]; at: number } | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The comment waiting on "Delete?" before it goes.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const { blocked } = useBlocks();
  const kudos = useKudos(useMemo(() => (id ? [id] : []), [id]));
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  // "5m ago" on the post is as of opening it, like the feed's.
  const [openedAt] = useState(() => Date.now());

  useEffect(() => {
    if (!id) return;
    const stopPost = subscribePost(id, setPost, (cause) => {
      console.warn('Could not load the post', cause);
      setPost(null);
    });
    const stopComments = subscribeComments(
      id,
      (list) => setComments({ list, at: Date.now() }),
      (cause) => {
        console.warn('Could not load comments', cause);
        setError('Could not load comments.');
      },
    );
    return () => {
      stopPost();
      stopComments();
    };
  }, [id]);

  async function send() {
    const body = text.trim();
    if (!body || !id || sending) return;
    setSending(true);
    setError(null);
    try {
      await addComment(uid, myName, id, body);
      setText('');
    } catch (cause) {
      console.warn('Could not post the comment', cause);
      setError('Your comment didn’t post. Please try again.');
    } finally {
      setSending(false);
    }
  }

  function remove(commentId: string) {
    if (!id) return;
    setConfirming(null);
    deleteComment(id, commentId).catch((cause) => {
      console.warn('Could not delete the comment', cause);
      setError('Could not delete that comment.');
    });
  }

  const ownsPost = post?.ownerUid === uid;
  // Comments from people the user blocked don't show.
  const shownComments = useMemo(
    () => comments?.list.filter((comment) => !blocked.has(comment.authorUid)) ?? [],
    [comments, blocked],
  );

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.header, { marginTop: insets.top + 12 }]}>
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <ChevronLeftIcon color={colors.text} />
        </HapticPressable>
        <Text accessibilityRole="header" style={styles.title}>
          Post
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {post === undefined ? (
          <ActivityIndicator color={colors.primary} style={styles.loading} />
        ) : post === null ? (
          <Text style={styles.empty}>This post isn’t available anymore.</Text>
        ) : (
          <PostDetails
            post={post}
            given={kudos.given.has(post.id)}
            onKudos={() => kudos.toggle(post.id)}
            onComments={() => input.current?.focus()}
            onMore={() => setMenuOpen(true)}
            mine={ownsPost}
            myUid={uid}
            openedAt={openedAt}
          />
        )}

        {comments === null ? null : shownComments.length === 0 ? (
          <Text style={styles.empty}>No comments yet. Say something nice.</Text>
        ) : (
          shownComments.map((comment) => (
            <View key={comment.id} style={styles.comment}>
              <MemberAvatar
                uid={comment.authorUid}
                name={comment.authorName}
                size={32}
                accessible={false}
                style={styles.commentAvatar}
              />
              <View style={styles.commentBody}>
                <View style={styles.commentHead}>
                  <Text style={styles.commentName}>{comment.authorName}</Text>
                  <Text style={styles.commentTime}>{timeAgo(comment.createdAt, comments.at)}</Text>
                  {(comment.authorUid === uid || ownsPost) &&
                    (confirming === comment.id ? (
                      <View style={styles.confirm}>
                        <Text style={styles.confirmText}>Delete?</Text>
                        <HapticPressable
                          accessibilityRole="button"
                          accessibilityLabel="Keep comment"
                          hitSlop={8}
                          onPress={() => setConfirming(null)}
                          style={({ pressed }) => [styles.confirmButton, pressed && styles.pressed]}
                        >
                          <Text style={styles.cancelText}>Cancel</Text>
                        </HapticPressable>
                        <HapticPressable
                          accessibilityRole="button"
                          accessibilityLabel="Confirm delete comment"
                          hitSlop={8}
                          onPress={() => remove(comment.id)}
                          style={({ pressed }) => [
                            styles.confirmButton,
                            styles.confirmDanger,
                            pressed && styles.pressed,
                          ]}
                        >
                          <Text style={styles.confirmDangerText}>Delete</Text>
                        </HapticPressable>
                      </View>
                    ) : (
                      <HapticPressable
                        accessibilityRole="button"
                        accessibilityLabel="Delete comment"
                        hitSlop={8}
                        onPress={() => setConfirming(comment.id)}
                        style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
                      >
                        <Text style={styles.deleteText}>Delete</Text>
                      </HapticPressable>
                    ))}
                  {comment.authorUid !== uid && !ownsPost && post && (
                    <HapticPressable
                      accessibilityRole="button"
                      accessibilityLabel={`Report comment by ${comment.authorName}`}
                      hitSlop={8}
                      onPress={() =>
                        setReporting({
                          kind: 'comment',
                          targetUid: comment.authorUid,
                          postId: post.id,
                          commentId: comment.id,
                        })
                      }
                      style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
                    >
                      <Text style={styles.reportText}>Report</Text>
                    </HapticPressable>
                  )}
                </View>
                <Text style={styles.commentText}>{comment.text}</Text>
              </View>
            </View>
          ))
        )}
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </ScrollView>

      {post && (
        <View style={[styles.composer, { paddingBottom: insets.bottom + 10 }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Add a comment"
            placeholderTextColor={colors.iconFaint}
            maxLength={MAX_COMMENT}
            multiline
            ref={input}
            accessibilityLabel="Comment"
            style={styles.input}
          />
          <HapticPressable
            accessibilityRole="button"
            accessibilityLabel="Post comment"
            accessibilityState={{ disabled: !text.trim() || sending }}
            disabled={!text.trim() || sending}
            onPress={() => void send()}
            style={({ pressed }) => [
              styles.send,
              (!text.trim() || sending) && styles.sendDisabled,
              pressed && styles.pressed,
            ]}
          >
            <BrandFill style={StyleSheet.absoluteFill} />
            {sending ? (
              <ActivityIndicator color={colors.onPrimary} />
            ) : (
              <Text style={styles.sendText}>Post</Text>
            )}
          </HapticPressable>
        </View>
      )}
      <PostOptionsSheet
        post={menuOpen ? post ?? null : null}
        myUid={uid}
        onClose={() => setMenuOpen(false)}
        onDeleted={() => (router.canGoBack() ? router.back() : router.navigate('/discover'))}
      />
      <ReportSheet myUid={uid} target={reporting} what="comment" onClose={() => setReporting(null)} />
    </KeyboardAvoidingView>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    header: {
      height: 48,
      marginHorizontal: 20,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    backButton: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 21,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    pressed: { opacity: 0.7 },
    title: { fontFamily: fonts.semiBold, fontSize: 21, letterSpacing: -0.4, color: colors.text },
    headerSpacer: { width: 42 },
    list: { flex: 1 },
    listContent: { padding: 20, gap: 12 },
    loading: { marginTop: 24 },
    empty: { fontFamily: fonts.medium, fontSize: 14, color: colors.icon, textAlign: 'center' },
    // Past the room kept for the options button, so the card sits centred in the box.
    comment: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
    commentAvatar: { marginTop: 1 },
    commentBody: { flex: 1, gap: 3 },
    commentHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    commentName: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.text },
    commentTime: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.iconFaint },
    delete: { marginLeft: 'auto' },
    deleteText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.danger },
    reportText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.icon },
    confirm: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 6 },
    confirmText: { fontFamily: fonts.semiBold, fontSize: 12.5, color: colors.text },
    confirmButton: {
      height: 26,
      paddingHorizontal: 10,
      justifyContent: 'center',
      borderRadius: 13,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
    },
    cancelText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.text },
    confirmDanger: { borderColor: colors.danger, backgroundColor: colors.danger },
    confirmDangerText: { fontFamily: fonts.semiBold, fontSize: 12.5, color: '#FFFFFF' },
    commentText: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.text },
    error: { fontFamily: fonts.medium, fontSize: 14, color: colors.danger, textAlign: 'center' },
    composer: {
      flexDirection: 'row',
      alignItems: 'flex-end',
      gap: 10,
      paddingHorizontal: 16,
      paddingTop: 10,
      borderTopWidth: 1,
      borderTopColor: colors.surfaceBorder,
      backgroundColor: colors.background,
    },
    input: {
      flex: 1,
      minHeight: 44,
      maxHeight: 120,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 12,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      fontFamily: fonts.medium,
      fontSize: 15,
      color: colors.text,
    },
    send: {
      height: 44,
      minWidth: 70,
      paddingHorizontal: 18,
      alignItems: 'center',
      justifyContent: 'center',
      overflow: 'hidden',
      borderRadius: 22,
    },
    sendDisabled: { opacity: 0.45 },
    sendText: { fontFamily: fonts.semiBold, fontSize: 15, color: colors.onPrimary },
  });
}
