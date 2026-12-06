package cur.kintsugi.hud;

import net.minecraft.network.PacketByteBuf;
import net.minecraft.network.RegistryByteBuf;
import net.minecraft.network.codec.PacketCodec;
import net.minecraft.network.codec.PacketCodecs;
import net.minecraft.network.packet.CustomPayload;
import net.minecraft.util.Identifier;

import java.util.ArrayList;
import java.util.List;

/** Paquetes del server al cliente: ajustes, evento actual y avisos. */
public final class HudPayloads {
    private HudPayloads() {}

    public record EventPayload(String text) implements CustomPayload {
        public static final Id<EventPayload> ID = new Id<>(Identifier.of("kintsugiland_hud", "event"));
        public static final PacketCodec<RegistryByteBuf, EventPayload> CODEC =
            PacketCodecs.string(200).xmap(EventPayload::new, EventPayload::text).cast();
        @Override public Id<? extends CustomPayload> getId() { return ID; }
    }

    public record NoticePayload(String text) implements CustomPayload {
        public static final Id<NoticePayload> ID = new Id<>(Identifier.of("kintsugiland_hud", "notice"));
        public static final PacketCodec<RegistryByteBuf, NoticePayload> CODEC =
            PacketCodecs.string(200).xmap(NoticePayload::new, NoticePayload::text).cast();
        @Override public Id<? extends CustomPayload> getId() { return ID; }
    }

    public record ConfigPayload(HudConfig config) implements CustomPayload {
        public static final Id<ConfigPayload> ID = new Id<>(Identifier.of("kintsugiland_hud", "config"));
        public static final PacketCodec<RegistryByteBuf, ConfigPayload> CODEC = PacketCodec.of(ConfigPayload::write, ConfigPayload::read);
        @Override public Id<? extends CustomPayload> getId() { return ID; }

        private static void write(ConfigPayload p, RegistryByteBuf buf) {
            HudConfig c = p.config;
            buf.writeString(c.title(), 100);
            buf.writeVarInt(c.messages().size());
            for (String m : c.messages()) buf.writeString(m, 300);
            buf.writeVarInt(c.firstDelaySeconds());
            buf.writeVarInt(c.everySeconds());
            buf.writeVarInt(c.visibleSeconds());
            buf.writeVarInt(c.noticeSeconds());
            buf.writeVarInt(c.slideInMs());
            buf.writeVarInt(c.slideOutMs());
        }

        private static ConfigPayload read(RegistryByteBuf buf) {
            String title = buf.readString(100);
            int n = Math.min(buf.readVarInt(), HudConfig.MAX_MESSAGES);
            List<String> ms = new ArrayList<>();
            for (int i = 0; i < n; i++) ms.add(buf.readString(300));
            return new ConfigPayload(new HudConfig(title, ms, buf.readVarInt(), buf.readVarInt(), buf.readVarInt(),
                buf.readVarInt(), buf.readVarInt(), buf.readVarInt()).sanitize());
        }
    }
}
