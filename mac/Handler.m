#import <Foundation/Foundation.h>
@interface ScrollBreakHandler : NSObject <NSExtensionRequestHandling>
@end
@implementation ScrollBreakHandler
- (void)beginRequestWithExtensionContext:(NSExtensionContext *)context {
    [context completeRequestReturningItems:@[] completionHandler:nil];
}
@end
