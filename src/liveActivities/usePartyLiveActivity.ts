// The Party Queue Live Activity, fed by the same Firestore snapshots as the party strip on the
// workout screen. While the app is backgrounded the snapshots stop, so the activity only moves
// again when the app runs (remote push updates need APNs Live Activity pushes, not built yet).

import { useEffect, useMemo, useRef } from 'react';

import { useParty } from '../backend/useParty';
import { useAvatarFiles } from '../widgets/useAvatarFiles';
import { widgetsImageDirectory } from './native';
import { EMPTY_MOMENTS, buildPartyActivityProps, parseCheerTarget, trackPartyMoments } from './partyState';
import { getPartyCheerHandler, handleActivityInteractions, partyActivity } from './runtime';
import { SUMMARY_DISMISS_MS } from './workoutState';

export function usePartyLiveActivity(params: {
  partyId: string | null;
  myUid: string;
  startedAt: number;
  mySetsDone: number;
  myRest: { startedAt: number; endsAt: number } | null;
}) {
  const { partyId, myUid } = params;
  const { party, members } = useParty(partyId);
  const moments = useRef(EMPTY_MOMENTS);
  const ended = useRef(false);
  const lastProps = useRef<ReturnType<typeof buildPartyActivityProps> | null>(null);
  // Everyone's real face, you included, as files the widget extension can read.
  const faceUids = useMemo(
    () => [myUid, ...members.filter((m) => m.uid !== myUid && (m.state === 'joined' || m.state === 'left')).map((m) => m.uid)],
    [members, myUid],
  );
  const photos = useAvatarFiles('party', partyId ? faceUids : NO_UIDS);

  // Friends' sets become "just finished" moments as their snapshots change.
  useEffect(() => {
    if (!party) return;
    moments.current = trackPartyMoments(moments.current, members, myUid, party.routine?.exercises ?? [], Date.now());
  }, [party, members, myUid]);

  useEffect(() => {
    if (!partyId || ended.current) return;
    // Gone, ended for everyone, or you left: nothing to follow any more.
    const me = members.find((member) => member.uid === myUid);
    if (party === null || party?.status === 'ended' || me?.state === 'left') {
      if (partyActivity.showing) void partyActivity.end('immediate');
      return;
    }
    if (!party) return;
    const friends = members.filter((m) => m.uid !== myUid && (m.state === 'joined' || m.state === 'left'));
    if (friends.length === 0) return;
    const props = buildPartyActivityProps(
      {
        party,
        members,
        myUid,
        mySetsDone: params.mySetsDone,
        myRest: params.myRest,
        moments: moments.current,
        startedAt: params.startedAt,
        canCheer: getPartyCheerHandler() !== null,
        img: widgetsImageDirectory(),
        photos,
      },
      Date.now(),
    );
    lastProps.current = props;
    // While you rest, the activity goes stale when the rest ends, and the layout then flips your
    // row back to "Lifting" without the app running (like the workout activity's GO).
    const restEnd = params.myRest && params.myRest.endsAt > Date.now() ? new Date(params.myRest.endsAt) : undefined;
    partyActivity.show(props, restEnd);
  });

  useEffect(() => {
    if (!partyId) return;
    partyActivity.reset();
    const taps = handleActivityInteractions(partyActivity, (target) => {
      const uid = parseCheerTarget(target);
      const cheer = getPartyCheerHandler();
      if (uid && cheer) cheer(uid).catch((error) => console.warn('Could not send the cheer', error));
    });
    return () => {
      taps.remove();
      if (!ended.current) void partyActivity.end('immediate');
    };
  }, [partyId]);

  return {
    /** Your part is done: a final card stays for 15 minutes, or it goes at once if discarded. */
    end(finished: boolean) {
      if (ended.current) return;
      ended.current = true;
      const last = lastProps.current;
      if (!finished || !last) {
        void partyActivity.end('immediate');
        return;
      }
      void partyActivity.end(
        { after: new Date(Date.now() + SUMMARY_DISMISS_MS) },
        {
          ...last,
          label: 'PARTY QUEUE · YOU FINISHED',
          rows: last.rows.map((row) => (row.tone === 'you' ? { ...row, where: '', status: 'Finished', tone: 'you' } : row)),
          myRestEndsAt: 0,
          myRestStartedAt: 0,
          cheer: null,
        },
      );
    },
  };
}

const NO_UIDS: string[] = [];
