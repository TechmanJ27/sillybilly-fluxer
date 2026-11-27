import {
    Client,
    EmbedBuilder,
    ErrorCodes,
    Events,
    FluxerError,
    Message,
    parsePrefixCommand,
    User
} from '@fluxerjs/core';
import {disabledCache, initializeDisabledCache} from "./functions/commandCache.js";
import {actionCommands} from "./actionCommands.js";
import 'dotenv/config';
import {generateMarkovstr} from "./functions/markovEngine.js";
import {generateMarkovWeights, globalWeights} from "./functions/markovIndex.js";

const PREFIX = '!';
const BRAND_COLOR = 0x4641d9;

async function disabledCheck(message: Message, name: string) {
    if (message.guildId != null) {
        if (disabledCache[message.guildId]?.includes(name)) {
            await message.reply("Command is disabled in guild");
            return true;
        }
    }
    return false;
}

initializeDisabledCache();

const commands: Map<string, { description: string; execute: Function; }> = new Map();

commands.set('help', {
    description: 'List available commands',
    async execute(message: Message) {
        const fields = [...commands.entries()].map(([name, cmd]) => ({
            name: `${PREFIX}${name}`,
            value: cmd.description,
            inline: true,
        }));
        const embed = new EmbedBuilder()
            .setTitle('Commands')
            .setDescription(
                `Use \`${PREFIX}<command>\`. Also try \`examples/voice-bot.js\` (voice being reworked) and \`info-bot.js\`.`,
            )
            .setColor(BRAND_COLOR)
            .addFields(...fields)
            .setTimestamp();
        await message.reply({ embeds: [embed] });
    },
});

export function pickRandom<T>(arr: T[]): T {
    const index: number = Math.floor(Math.random() * arr.length);
    if (arr[index] === undefined) {
        throw new Error(`Index ${index} is out of bounds for array of length ${arr.length}`);
    }
    return arr[index];
}

function format(str: string, user: User, target: User) {
    return str.replace(/{user}/g, user.toString()).replace(/{target}/g, target.toString());
}

for (const cmd of actionCommands) {
    commands.set(cmd.name, {
        description: cmd.description,
        async execute(message: Message, client: Client, args: string[]) {
            if (args.length !== 1 || !args[0]) {
                return message.reply("Invalid number of arguments");
            }

            const targetId = args[0].replace(/^<@!?|>$/g, '');

            let targetUser: User;
            try {
                targetUser = await client.users.fetch(targetId);
            } catch {
                return message.reply("Could not find that user.");
            }

            const user = message.author;
            let raw: string;

            if (user.id === targetUser.id) {
                raw = cmd.selfResponse || pickRandom(cmd.responses);
            } else if (targetUser.id === client.user?.id) {
                raw = cmd.bot || pickRandom(cmd.responses);
            } else {
                raw = pickRandom(cmd.responses);
            }

            await message.reply(format(raw, user, targetUser));
        }
    });
}

const activeGenerations = new Set<string>();

commands.set('markovstr', {
    description: "Generate a Markov string based on a user's messages",
    async execute(message: Message, client: Client, args: string[]) {

        if (args.length !== 1) return await message.reply("Invalid number of arguments");

        const member = await message.guild?.members.fetch(args[0]!);
        if (!member) {
            await message.reply({
                content: "User not found in this server.",
            });
            return;
        }

        const lockKey = `${message.guildId}:${member.id}`;
        if (activeGenerations.has(lockKey)) {
            await message.reply({
                content: "Already generating a Markov string for that user. Please wait a moment and try again.",
            });
            return;
        }

        await message.reply({
            content: `Generating Markov string... User: <@${member.id}>`,
            allowedMentions: {parse: []},
        });

        activeGenerations.add(lockKey);

        try {
            let guildEntry = globalWeights.get(message.guildId!);
            if (!guildEntry) {
                guildEntry = new Map();
                globalWeights.set(message.guildId!, guildEntry);
            }

            const userEntry = guildEntry.get(member.id);
            const now = Math.floor(Date.now() / 1000);

            if (!userEntry || now - userEntry.dateTime > 86400) {
                await generateMarkovWeights(member);
            }

            const text = generateMarkovstr(message.guildId!, member.id).slice(0, 2000);
            if (!text) {
                await message.reply({
                    content: "I couldn't find any messages from that user to learn from.",
                });
                return;
            }

            await message.reply({
                content: text,
                allowedMentions: {parse: []},
            });
        } catch (err) {
            console.error(err);
            await message.reply({content: "Something went wrong",}).catch(() => {});
        } finally {
            activeGenerations.delete(lockKey);
        }
    }
});

const token = process.env.FLUXER_BOT_TOKEN;
if (!token) {
    console.error('Error: Set FLUXER_BOT_TOKEN environment variable');
    process.exit(1);
}

const client = new Client({
    rest: process.env.FLUXER_API_URL ? { api: process.env.FLUXER_API_URL } : undefined,
});

client.on(Events.Ready, () => {
    console.log(`Logged in as ${client.user?.username}`);
    console.log(`Serving ${client.guilds.size} guild(s)`);
    client.user?.setPresence({
        status: 'online',
        customStatus: { text: 'Try !help' },
    });
});

client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || !message.content) return;
    const parsed = parsePrefixCommand(message.content, PREFIX);
    if (!parsed) return;

    const command = commands.get(parsed.command);
    if (!command) return;

    if (await disabledCheck(message, parsed.command)) return;

    try {
        await command.execute(message, client, parsed.args);
    } catch (err) {
        const code = err instanceof FluxerError ? err.code : null;
        console.error(`Error executing ${parsed.command}:`, code ?? err);
        if (code === ErrorCodes.EmptyMessage || code === ErrorCodes.InvalidMessageOptions) {
            await message.reply('That message payload was invalid.').catch(() => {});
            return;
        }
        await message.reply('An error occurred while running that command.').catch(() => {});
    }
});

client.on(Events.Error, (err) => console.error('Client error:', err));

try {
    await client.login(token);
} catch (err) {
    if (err instanceof FluxerError && err.code === ErrorCodes.InvalidToken) {
        console.error('Login failed: invalid token');
    } else {
        console.error('Login failed:', err);
    }
    process.exit(1);
}