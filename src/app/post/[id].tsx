import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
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
  BlockedTextError,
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
  MoreIcon,
  postLinks,
  toCard,
  WorkoutCard,
} from '../../components/screens/DiscoverScreen';
import { OptionsSheet, PostOptionsSheet, ReportSheet } from '../../components/social/SocialSheets';
import { ConfirmDialog } from '../../components/common/ConfirmDialog';
import { ChevronLeftIcon } from '../../components/common/icons';
import { BrandFill } from '../../components/common/BrandFill';
import { HapticPressable } from '../../components/common/HapticPressable';
import { MemberAvatar } from '../../components/common/MemberAvatar';
import { useAuth } from '../../components/providers/AuthProvider';
import { useTheme, useThemedStyles } from '../../components/providers/ThemeProvider';
import { fonts, type ThemeColors } from '../../theme';

const MAX_COMMENT = 500;
const INPUT_MAX_HEIGHT = 120;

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
  // The comment whose "•••" menu is open, and the one waiting on "Delete comment?".
  const [commentMenu, setCommentMenu] = useState<Comment | null>(null);
  const [confirming, setConfirming] = useState<Comment | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reporting, setReporting] = useState<ReportTarget | null>(null);
  const { blocked } = useBlocks();
  const kudos = useKudos(useMemo(() => (id ? [id] : []), [id]));
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [inputScrolls, setInputScrolls] = useState(false);
  // With the keyboard up the composer sits on it, so it drops the home-indicator gap.
  const [keyboardUp, setKeyboardUp] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () =>
      setKeyboardUp(true),
    );
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () =>
      setKeyboardUp(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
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
      // Posted: put the keyboard away so the new comment is in view.
      Keyboard.dismiss();
    } catch (cause) {
      console.warn('Could not post the comment', cause);
      setError(cause instanceof BlockedTextError ? cause.message : 'Your comment didn’t post. Please try again.');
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
      <View
        style={[styles.header, { marginTop: insets.top + 12 }]}
        onStartShouldSetResponder={() => {
          Keyboard.dismiss();
          return false;
        }}
      >
        <HapticPressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          hitSlop={6}
          onPress={() => (router.canGoBack() ? router.back() : router.navigate('/discover'))}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <ChevronLeftIcon color={colors.text} size={22} />
        </HapticPressable>
        <Text accessibilityRole="header" style={styles.title}>
          Post
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        style={styles.list}
        contentContainerStyle={styles.listContent}
        // Tapping anywhere that isn't a button puts the keyboard away (the content fills the
        // screen, so empty space below short threads counts too).
        keyboardShouldPersistTaps="handled"
        // Dragging the post either way puts it away, even when the thread is too short to scroll.
        keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
        alwaysBounceVertical
        onScrollBeginDrag={() => Keyboard.dismiss()}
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
                  {post && (
                    <HapticPressable
                      accessibilityRole="button"
                      accessibilityLabel={`Options for ${comment.authorUid === uid ? 'your' : `${comment.authorName}’s`} comment`}
                      hitSlop={10}
                      onPress={() => setCommentMenu(comment)}
                      style={({ pressed }) => [styles.commentMore, pressed && styles.pressed]}
                    >
                      <MoreIcon color={colors.iconFaint} size={18} />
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
        <View style={[styles.composer, { paddingBottom: (keyboardUp ? 0 : insets.bottom) + 10 }]}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Add a comment"
            placeholderTextColor={colors.iconFaint}
            maxLength={MAX_COMMENT}
            multiline
            // A short comment fits the box: it only scrolls once it grows past the maximum,
            // so the text and cursor can't be dragged around inside a one-line box.
            scrollEnabled={inputScrolls}
            onContentSizeChange={(event) =>
              setInputScrolls(event.nativeEvent.contentSize.height > INPUT_MAX_HEIGHT)
            }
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
      <OptionsSheet
        visible={commentMenu !== null}
        title={commentMenu?.authorUid === uid ? 'Your comment' : `${commentMenu?.authorName ?? ''}’s comment`}
        onClose={() => setCommentMenu(null)}
        options={
          !commentMenu || !post
            ? []
            : [
                ...(commentMenu.authorUid === uid || ownsPost
                  ? [
                      {
                        label: 'Delete comment',
                        danger: true,
                        onPress: () => {
                          setConfirming(commentMenu);
                          setCommentMenu(null);
                        },
                      },
                    ]
                  : []),
                ...(commentMenu.authorUid !== uid
                  ? [
                      {
                        label: 'Report comment',
                        a11y: `Report comment by ${commentMenu.authorName}`,
                        danger: !ownsPost,
                        onPress: () => {
                          setReporting({
                            kind: 'comment',
                            targetUid: commentMenu.authorUid,
                            postId: post.id,
                            commentId: commentMenu.id,
                          });
                          setCommentMenu(null);
                        },
                      },
                    ]
                  : []),
              ]
        }
      />
      <ConfirmDialog
        visible={confirming !== null}
        title="Delete comment?"
        detail={
          confirming?.authorUid === uid
            ? 'Your comment comes off this post for everyone.'
            : `${confirming?.authorName ?? 'Their'}’s comment comes off your post for everyone.`
        }
        confirmLabel="Delete"
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          if (confirming) remove(confirming.id);
        }}
      />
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
    // A bare chevron, lined up with the content edge; the tap area stays 42pt.
    backButton: {
      width: 42,
      height: 42,
      alignItems: 'flex-start',
      justifyContent: 'center',
      marginLeft: -4,
    },
    pressed: { opacity: 0.7 },
    title: { fontFamily: fonts.semiBold, fontSize: 21, letterSpacing: -0.4, color: colors.text },
    headerSpacer: { width: 42 },
    list: { flex: 1 },
    listContent: { flexGrow: 1, padding: 20, gap: 12 },
    loading: { marginTop: 24 },
    empty: { fontFamily: fonts.medium, fontSize: 14, color: colors.icon, textAlign: 'center' },
    // Past the room kept for the options button, so the card sits centred in the box.
    comment: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
    commentAvatar: { marginTop: 1 },
    commentBody: { flex: 1, gap: 3 },
    commentHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    commentName: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.text },
    commentTime: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.iconFaint },
    commentMore: {
      marginLeft: 'auto',
      width: 28,
      height: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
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
      maxHeight: INPUT_MAX_HEIGHT,
      paddingHorizontal: 16,
      paddingTop: 12,
      paddingBottom: 12,
      textAlignVertical: 'center',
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
