import LeagueTeamsList from '../shared/LeagueTeamsList';
import { getLeagueStage } from '../../services/leagueStage';
import InviteCard from './InviteCard';

// League info, before the draft: who has joined, and the invite code for every member while the
// league is filling. Display only: copying is League's handler.
export default function TeamsView({ leagueData, teams, myUid, inviteCopied, onCopyInvite, onOpenTeam }) {
  const filling = getLeagueStage(leagueData) === 'filling';
  return (
    <div className="flex flex-col gap-4 max-w-xl w-full mx-auto">
      {filling && leagueData.inviteCode && (
        <InviteCard inviteCode={leagueData.inviteCode} copied={inviteCopied} onCopy={onCopyInvite} />
      )}
      <LeagueTeamsList
        teams={teams}
        maxTeams={leagueData.maxTeams || 0}
        commissionerId={leagueData.ownerId}
        myUid={myUid}
        onOpenTeam={onOpenTeam}
      />
    </div>
  );
}
