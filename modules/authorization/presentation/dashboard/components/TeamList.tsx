"use client";

import { useId, useMemo, useState, type ReactElement } from "react";
import { Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { AuthorizationAdministrationOverviewData } from "../types";
import { ToggleButton } from "./ToggleButton";

type TeamSummary = AuthorizationAdministrationOverviewData["teams"][number];

const TEAMS_BEFORE_SEARCH = 8;

/** Active Teams first; the server order is kept inside each part. */
export function sortTeamsActiveFirst(teams: readonly TeamSummary[]): readonly TeamSummary[] {
    return [...teams.filter((team) => team.isActive), ...teams.filter((team) => !team.isActive)];
}

export function TeamList({
    teams,
    selectedTeamId,
    onSelectTeam,
    onCreateTeam,
}: {
    readonly teams: readonly TeamSummary[];
    readonly selectedTeamId: number | null;
    readonly onSelectTeam: (teamId: number) => void;
    readonly onCreateTeam: () => void;
}): ReactElement {
    const selectId = useId();
    const searchId = useId();
    const [query, setQuery] = useState("");
    const sortedTeams = useMemo(() => sortTeamsActiveFirst(teams), [teams]);
    const normalizedQuery = query.trim().toLocaleLowerCase();
    const visibleTeams = sortedTeams.filter((team) => team.name.toLocaleLowerCase().includes(normalizedQuery));

    return (
        <>
            <div className="flex items-end gap-2.5 @min-[48rem]:hidden">
                <div className="min-w-0 flex-1 space-y-1.5">
                    <Label htmlFor={selectId}>ทีม</Label>
                    <select
                        id={selectId}
                        value={selectedTeamId ?? ""}
                        onChange={(event) => onSelectTeam(Number(event.target.value))}
                        className="h-11 w-full rounded-md border border-input bg-surface-raised px-3 text-[15px] font-semibold text-content-heading focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                    >
                        {selectedTeamId === null ? <option value="" disabled>เลือกทีม</option> : null}
                        {sortedTeams.map((team) => (
                            <option key={team.id} value={team.id}>
                                {team.name}{team.isActive ? "" : " — ปิดใช้งาน"}
                            </option>
                        ))}
                    </select>
                </div>
                <CreateTeamButton onClick={onCreateTeam} />
            </div>
            <nav aria-label="เลือกทีม" className="hidden space-y-2.5 @min-[48rem]:block">
                {teams.length > TEAMS_BEFORE_SEARCH ? (
                    <div className="space-y-1.5">
                        <Label htmlFor={searchId}>ค้นหาทีม</Label>
                        <Input
                            id={searchId}
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder="ชื่อทีม"
                            autoComplete="off"
                            className="bg-surface-raised"
                        />
                    </div>
                ) : null}
                <ul className="space-y-0.5 rounded-xl border border-border-subtle bg-surface-raised p-1.5">
                    {visibleTeams.map((team) => (
                        <li key={team.id}>
                            <ToggleButton
                                variant="item"
                                pressed={team.id === selectedTeamId}
                                onClick={() => onSelectTeam(team.id)}
                                className="w-full py-2 text-left"
                            >
                                <span className="block break-words text-content-heading">{team.name}</span>
                                <span className="block text-[13px] font-medium text-content-secondary">
                                    {team.membershipCount} คน{team.isActive ? "" : " · ปิดใช้งาน"}
                                </span>
                            </ToggleButton>
                        </li>
                    ))}
                    {visibleTeams.length === 0 ? (
                        <li role="status" className="px-3 py-3 text-sm text-content-secondary">ไม่พบทีมที่ตรงกับคำค้น</li>
                    ) : null}
                </ul>
                <CreateTeamButton onClick={onCreateTeam} className="w-full" />
            </nav>
        </>
    );
}

function CreateTeamButton({
    onClick,
    className,
}: {
    readonly onClick: () => void;
    readonly className?: string;
}): ReactElement {
    return (
        <Button type="button" variant="outline" onClick={onClick} className={className}>
            <Plus aria-hidden="true" />สร้างทีม
        </Button>
    );
}
