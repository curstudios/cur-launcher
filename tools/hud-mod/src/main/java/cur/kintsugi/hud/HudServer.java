package cur.kintsugi.hud;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.brigadier.arguments.StringArgumentType;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.command.v2.CommandRegistrationCallback;
import net.fabricmc.fabric.api.networking.v1.PayloadTypeRegistry;
import net.fabricmc.fabric.api.networking.v1.ServerPlayConnectionEvents;
import net.fabricmc.fabric.api.networking.v1.ServerPlayNetworking;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.command.CommandManager;
import net.minecraft.text.Text;

import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Lado servidor: comandos /evento y /aviso (solo operadores). El evento se guarda en
 * config/kintsugiland_hud.json y se envía a cada jugador al entrar y cuando cambia.
 */
public class HudServer implements ModInitializer {
    private static final int MAX = 120;
    private static final Gson GSON = new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create();
    private static String event = "";
    private static HudConfig config = HudConfig.DEFAULT;

    @Override
    public void onInitialize() {
        PayloadTypeRegistry.playS2C().register(HudPayloads.EventPayload.ID, HudPayloads.EventPayload.CODEC);
        PayloadTypeRegistry.playS2C().register(HudPayloads.NoticePayload.ID, HudPayloads.NoticePayload.CODEC);
        PayloadTypeRegistry.playS2C().register(HudPayloads.ConfigPayload.ID, HudPayloads.ConfigPayload.CODEC);
        load();

        ServerPlayConnectionEvents.JOIN.register((handler, sender, server) -> {
            ServerPlayNetworking.send(handler.getPlayer(), new HudPayloads.ConfigPayload(config));
            ServerPlayNetworking.send(handler.getPlayer(), new HudPayloads.EventPayload(event));
        });

        CommandRegistrationCallback.EVENT.register((dispatcher, registryAccess, environment) -> {
            dispatcher.register(CommandManager.literal("hud")
                .requires(s -> s.hasPermissionLevel(2))
                .then(CommandManager.literal("recargar").executes(c -> {
                    load();
                    var players = c.getSource().getServer().getPlayerManager().getPlayerList();
                    for (var p : players) {
                        ServerPlayNetworking.send(p, new HudPayloads.ConfigPayload(config));
                        ServerPlayNetworking.send(p, new HudPayloads.EventPayload(event));
                    }
                    c.getSource().sendFeedback(() -> Text.literal("Ajustes del HUD recargados ("
                        + config.messages().size() + " frases) y enviados a " + players.size() + " jugador(es)."), true);
                    return 1;
                })));

            dispatcher.register(CommandManager.literal("evento")
                .requires(s -> s.hasPermissionLevel(2))
                .executes(c -> {
                    c.getSource().sendFeedback(() -> Text.literal(event.isEmpty()
                        ? "No hay evento activo. Usa /evento <texto> para ponerlo."
                        : "Evento actual: " + event), false);
                    return 1;
                })
                .then(CommandManager.literal("quitar").executes(c -> {
                    setEvent(c.getSource().getServer(), "");
                    c.getSource().sendFeedback(() -> Text.literal("Evento quitado."), true);
                    return 1;
                }))
                .then(CommandManager.argument("texto", StringArgumentType.greedyString()).executes(c -> {
                    String text = clean(StringArgumentType.getString(c, "texto"));
                    setEvent(c.getSource().getServer(), text);
                    c.getSource().sendFeedback(() -> Text.literal("Evento actualizado: " + text), true);
                    return 1;
                })));

            dispatcher.register(CommandManager.literal("aviso")
                .requires(s -> s.hasPermissionLevel(2))
                .then(CommandManager.argument("texto", StringArgumentType.greedyString()).executes(c -> {
                    String text = clean(StringArgumentType.getString(c, "texto"));
                    if (text.isEmpty()) return 0;
                    HudPayloads.NoticePayload payload = new HudPayloads.NoticePayload(text);
                    var players = c.getSource().getServer().getPlayerManager().getPlayerList();
                    for (var p : players) ServerPlayNetworking.send(p, payload);
                    c.getSource().sendFeedback(() -> Text.literal("Aviso enviado a " + players.size() + " jugador(es)."), true);
                    return 1;
                })));
        });
    }

    private static String clean(String s) {
        s = s.replaceAll("\\s+", " ").trim();
        return s.length() > MAX ? s.substring(0, MAX) : s;
    }

    private static void setEvent(MinecraftServer server, String text) {
        event = text;
        save();
        HudPayloads.EventPayload payload = new HudPayloads.EventPayload(text);
        for (var p : server.getPlayerManager().getPlayerList()) ServerPlayNetworking.send(p, payload);
    }

    private static Path file() {
        return FabricLoader.getInstance().getConfigDir().resolve("kintsugiland_hud.json");
    }

    private static void load() {
        Path f = file();
        try {
            if (Files.exists(f)) {
                JsonObject o = JsonParser.parseString(Files.readString(f)).getAsJsonObject();
                event = o.has("event") ? clean(o.get("event").getAsString()) : "";
                config = HudConfig.fromJson(o);
                return;
            }
        } catch (Exception e) {
            // Archivo con errores: se usan los valores por defecto y no se pisa el archivo.
            event = "";
            config = HudConfig.DEFAULT;
            return;
        }
        event = "";
        config = HudConfig.DEFAULT;
        save(); // primera vez: crea el archivo con los valores por defecto para poder editarlo
    }

    private static void save() {
        try {
            JsonObject o = new JsonObject();
            o.addProperty("event", event);
            config.writeTo(o);
            Files.writeString(file(), GSON.toJson(o));
        } catch (Exception ignored) {
            // Si no se puede guardar, el evento sigue activo hasta reiniciar.
        }
    }
}
