package app.linguascripter.reader;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(android.os.Bundle state) {
        registerPlugin(ReaderPlugin.class);
        super.onCreate(state);
    }
}
