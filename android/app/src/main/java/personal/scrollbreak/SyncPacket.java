package personal.scrollbreak;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class SyncPacket {
    static String seal(SecretKey key,String direction,String json) throws Exception {
        byte[] data=json.getBytes(StandardCharsets.UTF_8);
        if (data.length>512) throw new IllegalArgumentException("Sync packet too large.");
        byte[] plain=Arrays.copyOf(data,512);
        Arrays.fill(plain,data.length,plain.length,(byte)' ');
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE,key);
        cipher.updateAAD(("scrollbreak-v3-"+direction).getBytes(StandardCharsets.UTF_8));
        byte[] iv=cipher.getIV();
        if (iv.length!=12) throw new IllegalStateException("Unsupported GCM nonce.");
        byte[] packet=Arrays.copyOf(iv,540);
        byte[] encrypted=cipher.doFinal(plain);
        System.arraycopy(encrypted,0,packet,12,encrypted.length);
        return Base64.getEncoder().encodeToString(packet);
    }
    static String open(SecretKey key,String direction,String packet) throws Exception {
        if (packet.length()!=720) throw new IllegalArgumentException("Invalid sync response.");
        byte[] data=Base64.getDecoder().decode(packet);
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE,key,new GCMParameterSpec(128,data,0,12));
        cipher.updateAAD(("scrollbreak-v3-"+direction).getBytes(StandardCharsets.UTF_8));
        return new String(cipher.doFinal(data,12,data.length-12),StandardCharsets.UTF_8).trim();
    }
}
