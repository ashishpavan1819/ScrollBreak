package personal.scrollbreak;

public class ChannelPolicyTest {
    public static void main(String[] args) {
        ChannelPolicy p=new ChannelPolicy();
        String handle="@study";
        assert ChannelPolicy.studyName("Study Group","@studygroup");
        assert !ChannelPolicy.studyName("Study Group 2","@studygroup");
        assert ChannelPolicy.signedInName("Signed in as \nStudy Group\nuser@example.invalid").equals("Study Group");
        assert ChannelPolicy.signedInName("Recommended by Study Group").isEmpty();
        assert ChannelPolicy.signedInName("Signed in as: @regular").equals("@regular");
        assert ChannelPolicy.signedInName("Signed in as Study Group").equals("Study Group");
        p.select(handle,ChannelPolicy.STUDY);
        p.header(handle,ChannelPolicy.OTHER); // outgoing account header during the switch
        assert !p.shouldLimit(handle);
        p.select(handle,ChannelPolicy.OTHER);
        p.header(handle,ChannelPolicy.UNKNOWN);
        assert p.shouldLimit(handle);
        p.header(handle,ChannelPolicy.STUDY);
        assert !p.shouldLimit(handle);
        p.reset();
        assert ChannelPolicy.pickerLabel("Switch account, Study, user@example.invalid",handle)==ChannelPolicy.STUDY;
        assert ChannelPolicy.pickerLabel("Regular, @regular",handle)==ChannelPolicy.OTHER;
        assert ChannelPolicy.pickerLabel("user@example.invalid",handle)==ChannelPolicy.UNKNOWN;
        p.select(handle,ChannelPolicy.STUDY);
        p.signIn(handle,ChannelPolicy.OTHER);
        assert !p.shouldLimit(handle);
        p.reset();
        p.select(handle,ChannelPolicy.OTHER);
        p.signIn(handle,ChannelPolicy.STUDY);
        assert p.shouldLimit(handle);
        p.reset();
        p.select(handle,ChannelPolicy.STUDY);
        assert !p.shouldLimit(handle);
        p.reset();
        assert p.shouldLimit("");
        p.observe(handle,ChannelPolicy.UNKNOWN);
        assert !p.shouldLimit(handle);
        p.observe(handle,ChannelPolicy.STUDY);
        p.observe(handle,ChannelPolicy.UNKNOWN); // lecture page has no account header
        assert !p.shouldLimit(handle);
        p.reset(); // account picker, foreground change, or cold launch
        assert !p.shouldLimit(handle);
        p.observe(handle,ChannelPolicy.OTHER);
        p.observe(handle,ChannelPolicy.UNKNOWN);
        assert p.shouldLimit(handle);
        p.observe(handle,ChannelPolicy.STUDY);
        assert !p.shouldLimit(handle);
        p.observe(handle,ChannelPolicy.OTHER);
        p.reset();
        assert !p.shouldLimit(handle);
        p.observe(handle,ChannelPolicy.OTHER);
        p.observe("@newstudy",ChannelPolicy.UNKNOWN);
        assert !p.shouldLimit("@newstudy");
    }
}
