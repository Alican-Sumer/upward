import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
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
import { useBlocks } from '../../backend/useSocial';
import { MoreIcon } from '../../components/screens/DiscoverScreen';
import { PostOptionsSheet, ReportSheet } from '../../components/social/SocialSheets';
import { ChevronLeftIcon } from '../../components/common/icons';
import { BrandFill } from '../../components/common/BrandFill';
import { HapticPressable } from '../../components/common/HapticPressable';
import { MemberAvatar } from '../../components/common/MemberAvatar';
import { PostedCard } from '../../components/social/PostedCard';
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

/** A post's comments, with a box to add one. */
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
          Comments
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
          <View style={styles.postCard}>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={ownsPost ? 'Options for your post' : `Options for ${post.ownerName}'s post`}
              hitSlop={10}
              onPress={() => setMenuOpen(true)}
              style={({ pressed }) => [styles.postMore, pressed && styles.pressed]}
            >
              <MoreIcon color={colors.icon} />
            </HapticPressable>
            <HapticPressable
              accessibilityRole="button"
              accessibilityLabel={`${post.ownerName}'s profile`}
              hitSlop={6}
              onPress={() =>
                post.ownerUid === uid
                  ? router.navigate('/profile')
                  : router.push({ pathname: '/user/[uid]', params: { uid: post.ownerUid } })
              }
              style={({ pressed }) => [styles.ownerLink, pressed && styles.pressed]}
            >
              <MemberAvatar uid={post.ownerUid} name={post.ownerName} size={24} accessible={false} />
              <Text style={styles.postOwner}>{post.ownerName}</Text>
            </HapticPressable>
            <Text style={styles.postTitle}>{post.kind === 'milestone' ? post.headline : post.title}</Text>
            {post.caption ? <Text style={styles.postCaption}>{post.caption}</Text> : null}
            {post.card ? (
              <PostedCard
                card={post.card}
                ownerUid={post.ownerUid}
                ownerName={post.ownerName}
                style={styles.postedCard}
              />
            ) : null}
          </View>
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
    postCard: {
      padding: 16,
      paddingRight: 44,
      borderRadius: 22,
      borderWidth: 1,
      borderColor: colors.surfaceBorder,
      backgroundColor: colors.surface,
      gap: 4,
    },
    ownerLink: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8 },
    postOwner: { fontFamily: fonts.semiBold, fontSize: 13, color: colors.icon },
    postTitle: {
      fontFamily: fonts.display,
      fontSize: 22,
      letterSpacing: -0.5,
      paddingRight: 4,
      color: colors.text,
    },
    postCaption: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.text },
    // Past the room kept for the options button, so the card sits centred in the box.
    postedCard: { marginTop: 6, width: undefined, alignSelf: 'stretch', marginRight: -28 },
    comment: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
    commentAvatar: { marginTop: 1 },
    commentBody: { flex: 1, gap: 3 },
    commentHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    commentName: { fontFamily: fonts.semiBold, fontSize: 14.5, color: colors.text },
    commentTime: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.iconFaint },
    delete: { marginLeft: 'auto' },
    deleteText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.danger },
    reportText: { fontFamily: fonts.medium, fontSize: 12.5, color: colors.icon },
    postMore: {
      position: 'absolute',
      top: 8,
      right: 8,
      zIndex: 1,
      width: 36,
      height: 36,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 18,
    },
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
