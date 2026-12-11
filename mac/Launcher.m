#import <Cocoa/Cocoa.h>
#import <SafariServices/SafariServices.h>
int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        [app activateIgnoringOtherApps:YES];
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"ScrollBreak";
        alert.informativeText = @"Enable ScrollBreak in Safari Extensions, then open its toolbar button to pair your shared limits. Chrome uses the browser folder in the download.";
        [alert addButtonWithTitle:@"Open Safari Extensions"];
        [alert addButtonWithTitle:@"Done"];
        if ([alert runModal] == NSAlertFirstButtonReturn) {
            [SFSafariApplication showPreferencesForExtensionWithIdentifier:@"personal.scrollbreak.mac.extension" completionHandler:^(NSError *error) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (error) { NSAlert *notice = [NSAlert alertWithError:error]; [notice runModal]; }
                    [app terminate:nil];
                });
            }];
            [app run];
        }
        return 0;
    }
}
