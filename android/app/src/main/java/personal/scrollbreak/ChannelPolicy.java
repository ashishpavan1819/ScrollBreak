package personal.scrollbreak;

/** Only enforce a configured YouTube limit after identifying another account. */
final class ChannelPolicy {
    static final java.util.regex.Pattern HANDLE=java.util.regex.Pattern.compile(
        "(?:^|[\\s,·(])(@[\\p{L}\\p{M}\\p{N}._-]+)(?=$|[\\s,·)])");
    static final int UNKNOWN=0, STUDY=1, OTHER=2;
    private String configuredHandle="";
    private int channel=UNKNOWN;

    static String signedInName(String label) {
        java.util.regex.Matcher message = java.util.regex.Pattern.compile(
            "(?i)^Signed in as(?:\\s*:\\s*|\\s+)([^\\r\\n]+)").matcher(label.trim());
        return message.find() ? message.group(1).trim() : "";
    }

    static boolean studyName(String name,String handle) {
        return handle.length()>1 && name.replaceAll("\\s+","").equalsIgnoreCase(handle.substring(1));
    }
    private boolean selectedAccount;
    void select(String handle,int observation) {
        reset();
        observe(handle,observation);
        selectedAccount=observation!=UNKNOWN;
    }

    // A sign-in toast can outlive its picker. Only the next account choice can
    // supersede a row the user explicitly selected.
    void signIn(String handle,int observation) {
        if (!selectedAccount || !configuredHandle.equalsIgnoreCase(handle)) observe(handle,observation);
    }

    static int pickerLabel(String label,String handle) {
        int identity=UNKNOWN;
        for (String part:label.split("[,\\r\\n·]+")) {
            String field=part.trim();
            if (field.equalsIgnoreCase(handle) || studyName(field,handle)) return STUDY;
            if (HANDLE.matcher(field).matches()) identity=OTHER;
        }
        return identity;
    }

    void header(String handle,int observation) {
        if (selectedAccount && configuredHandle.equalsIgnoreCase(handle) && channel==STUDY) return;
        observe(handle,observation);
    }

    void reset() {
        selectedAccount=false;
        channel=UNKNOWN;
        configuredHandle="";
    }

    void observe(String handle,int observation) {
        if (!configuredHandle.equalsIgnoreCase(handle)) {
            channel=UNKNOWN;
            configuredHandle=handle;
        }
        if (observation!=UNKNOWN) channel=observation;
    }

    boolean shouldLimit(String handle) {
        return handle.isEmpty() || (configuredHandle.equalsIgnoreCase(handle) && channel==OTHER);
    }
}
