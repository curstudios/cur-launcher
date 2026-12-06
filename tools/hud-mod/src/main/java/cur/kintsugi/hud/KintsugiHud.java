package cur.kintsugi.hud;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandManager;
import net.fabricmc.fabric.api.client.command.v2.ClientCommandRegistrationCallback;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayNetworking;
import net.fabricmc.fabric.api.client.rendering.v1.HudRenderCallback;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.font.TextRenderer;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.network.ServerInfo;
import net.minecraft.client.render.RenderTickCounter;
import net.minecraft.text.Style;
import net.minecraft.text.Text;

import java.time.LocalTime;
import java.time.format.DateTimeFormatter;
import java.util.Random;

/**
 * Panel en la esquina inferior izquierda que se desliza cada cierto tiempo: nombre del server,
 * un mensaje, el evento actual, conectados y hora. Se puede mostrar con /kintsugi.
 * El evento y los avisos los manda el server con /evento y /aviso (el mod también va en el server).
 */
public class KintsugiHud implements ClientModInitializer {
    private static final int PANEL = 0xD9141415;
    private static final int LINE = 0x33FFFFFF;
    private static final int WHITE = 0xFFEDEDED;
    private static final int MUTED = 0xFFA1A1A6;
    private static final int ACCENT = 0xFFFFFFFF;
    private static final int MAX_TEXT = 220;
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm");

    private final Random random = new Random();

    // Ajustes que manda el server (hasta que llegan, los de por defecto)
    private volatile HudConfig cfg = HudConfig.DEFAULT;

    // Datos que manda el server
    private volatile String event = "";
    private volatile String notice = "";
    private volatile boolean noticePending = false;

    // Estado de la animación
    private long showAt = -1L;       // cuándo empezó a mostrarse
    private long holdMs = 8_000L;
    private long nextAuto = -1L;
    private String message = HudConfig.DEFAULT.messages().get(0);
    private boolean firstPending = false;
    private boolean isNotice = false;
    private boolean wasInWorld = false;

    @Override
    public void onInitializeClient() {
        HudRenderCallback.EVENT.register(this::render);

        ClientCommandRegistrationCallback.EVENT.register((dispatcher, registryAccess) ->
            dispatcher.register(ClientCommandManager.literal("kintsugi")
                .executes(ctx -> {
                    show(false);
                    return 1;
                })
                ));

        ClientPlayNetworking.registerGlobalReceiver(HudPayloads.ConfigPayload.ID, (payload, ctx) -> {
            cfg = payload.config();
            if (firstPending) nextAuto = System.currentTimeMillis() + cfg.firstDelaySeconds() * 1000L;
        });
        ClientPlayNetworking.registerGlobalReceiver(HudPayloads.EventPayload.ID, (payload, ctx) -> event = payload.text());
        ClientPlayNetworking.registerGlobalReceiver(HudPayloads.NoticePayload.ID, (payload, ctx) -> {
            notice = payload.text();
            noticePending = true;
        });
    }

    private void show(boolean asNotice) {
        isNotice = asNotice;
        HudConfig c = cfg;
        message = asNotice ? notice : c.messages().get(random.nextInt(c.messages().size()));
        holdMs = (asNotice ? c.noticeSeconds() : c.visibleSeconds()) * 1000L;
        firstPending = false;
        showAt = System.currentTimeMillis();
    }

    private void render(DrawContext ctx, RenderTickCounter tick) {
        MinecraftClient mc = MinecraftClient.getInstance();
        long now = System.currentTimeMillis();

        boolean inWorld = mc.player != null;
        if (inWorld && !wasInWorld) { nextAuto = now + cfg.firstDelaySeconds() * 1000L; showAt = -1L; firstPending = true; }
        wasInWorld = inWorld;
        if (!inWorld) return;

        if (showAt < 0) {
            if (noticePending) { noticePending = false; show(true); }
            else if (nextAuto > 0 && now >= nextAuto) show(false);
        }
        if (showAt < 0) return;

        long slideIn = cfg.slideInMs(), slideOut = cfg.slideOutMs();
        long t = now - showAt;
        long total = slideIn + holdMs + slideOut;
        if (t >= total) {
            showAt = -1L;
            nextAuto = now + cfg.everySeconds() * 1000L;
            return;
        }
        if (mc.options.hudHidden || mc.getDebugHud().shouldShowDebugHud()) return;

        double slide; // 0 = fuera de pantalla, 1 = en su sitio
        if (t < slideIn) {
            double p = (double) t / slideIn;
            slide = 1 - Math.pow(1 - p, 3);          // ease-out cúbico
        } else if (t > slideIn + holdMs) {
            double p = (double) (t - slideIn - holdMs) / slideOut;
            slide = 1 - p * p * p;                   // ease-in cúbico
        } else {
            slide = 1;
        }
        draw(ctx, mc, slide);
    }

    private void draw(DrawContext ctx, MinecraftClient mc, double slide) {
        TextRenderer font = mc.textRenderer;
        int online = mc.getNetworkHandler() != null ? mc.getNetworkHandler().getPlayerList().size() : 1;
        String count = online + (online == 1 ? " conectado" : " conectados");
        ServerInfo server = mc.getCurrentServerEntry();
        if (server != null && server.players != null && server.players.max() > 0) {
            count = online + " / " + server.players.max() + " conectados";
        }
        String time = LocalTime.now().format(CLOCK);
        String msg = font.trimToWidth(message, MAX_TEXT);
        String ev = event;
        boolean hasEvent = !ev.isEmpty();
        Text title = Text.literal(isNotice ? "AVISO" : cfg.title()).setStyle(Style.EMPTY.withBold(true));
        String eventLabel = "EVENTO";
        String eventText = hasEvent ? font.trimToWidth(ev, MAX_TEXT - font.getWidth(eventLabel) - 8) : "";

        int padX = 10, padY = 8, gap = 5, dot = 5;
        int rowH = font.fontHeight;
        int rowBottomW = dot + 6 + font.getWidth(count) + 18 + font.getWidth(time);
        int eventW = hasEvent ? font.getWidth(eventLabel) + 8 + font.getWidth(eventText) : 0;
        int inner = Math.max(Math.max(font.getWidth(title), font.getWidth(msg)), Math.max(rowBottomW, eventW));
        int w = inner + padX * 2;
        int h = padY + rowH + 3 + rowH + gap + 1 + gap + (hasEvent ? rowH + gap : 0) + rowH + padY;

        int margin = 8;
        int x = margin;
        // La barra de objetos está centrada y mide 182 px (más 29 px del slot de la mano secundaria).
        // Si el panel no cabe a su izquierda, se sube por encima de corazones y armadura.
        int hotbarLeft = ctx.getScaledWindowWidth() / 2 - 91 - 29 - margin;
        int bottom = (x + w <= hotbarLeft) ? margin : 64;
        int y = ctx.getScaledWindowHeight() - h - bottom;
        double offset = -(w + margin) * (1 - slide);

        ctx.getMatrices().push();
        ctx.getMatrices().translate(offset, 0, 0);

        ctx.fill(x, y, x + w, y + h, PANEL);
        ctx.fill(x, y, x + 2, y + h, ACCENT);
        ctx.fill(x + 2, y, x + w, y + 1, LINE);
        ctx.fill(x + 2, y + h - 1, x + w, y + h, LINE);

        int tx = x + padX + 1;
        int ty = y + padY;
        ctx.drawText(font, title, tx, ty, WHITE, false);
        ty += rowH + 3;
        ctx.drawText(font, msg, tx, ty, isNotice ? WHITE : MUTED, false);
        ty += rowH + gap;
        ctx.fill(tx, ty, x + w - padX, ty + 1, LINE);
        ty += 1 + gap;

        if (hasEvent) {
            ctx.drawText(font, eventLabel, tx, ty, MUTED, false);
            ctx.drawText(font, eventText, tx + font.getWidth(eventLabel) + 8, ty, WHITE, false);
            ty += rowH + gap;
        }

        int cy = ty + (rowH - dot) / 2;
        ctx.fill(tx, cy, tx + dot, cy + dot, ACCENT);
        ctx.drawText(font, count, tx + dot + 6, ty, WHITE, false);
        ctx.drawText(font, time, x + w - padX - font.getWidth(time), ty, MUTED, false);

        ctx.getMatrices().pop();
    }
}
