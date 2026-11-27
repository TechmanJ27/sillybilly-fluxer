import { GuildMember } from "@fluxerjs/core";
export type MarkovEntry = {
    dateTime: number;
    weights: Map<string, string[]>;
};
export declare const globalWeights: Map<string, Map<string, MarkovEntry>>;
export declare function indexMessages(user: GuildMember, maxMessagesPerChannel: number, maxTotalMessages?: number, concurrency?: number): Promise<string[]>;
export declare function generateMarkovWeights(user: GuildMember): Promise<Map<string, string[]> | undefined>;
//# sourceMappingURL=markovIndex.d.ts.map